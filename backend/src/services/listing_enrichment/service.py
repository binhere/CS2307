"""Enrich posted listings: nearest amenities into PostgreSQL, the listing into the Neo4j graph.

enrichment_step is a BackgroundStep: posting a listing and the geocoding step finding coordinates ask
it for a pass, and a pass enriches listings never enriched or whose coordinates changed since their
last enrichment. A listing without coordinates still gets its graph node with its ward, former
district and street, and no amenities. When Neo4j is enabled but does not answer, the step retries
with a growing delay; the step's advisory lock keeps it to one backend process at a time.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List

from loguru import logger
from sqlalchemy import text

from src.search.graph_repository import graph_repository
from src.services.background_step import BackgroundStep, PassResult
from src.services.monitoring.dashboard_refresh import dashboard_refresher
from src.services.listing_enrichment.amenities import NearbyAmenity, amenity_reference
from src.services.listing_enrichment.graph import SCHEMA_STATEMENTS, listing_statements
from src.services.price_training.preparation import parse_coordinates
from src.settings.event import postgres_client

BATCH_SIZE = 50
# Any constant works as long as every backend process uses the same one.
ADVISORY_LOCK_KEY = 2307_0010

LISTING_COLUMNS = """
    id, listing_id, listing_type, property_type, title, description, address, legal_status, furnishing,
    district, former_admin_area, posted_date, price_range, area, bedrooms, bathrooms, latitude_longitude, submission
"""
SELECT_DUE = f"""
SELECT {LISTING_COLUMNS} FROM properties
WHERE source = 'user' AND is_active = true AND is_deleted = false
  AND enriched_coordinates IS DISTINCT FROM COALESCE(latitude_longitude, '')
ORDER BY id
LIMIT :limit
"""
SELECT_ONE = f"SELECT {LISTING_COLUMNS} FROM properties WHERE id = :id"
INSERT_AMENITY = """
INSERT INTO listing_amenity_distances
    (listing_id, listing_node_id, amenity_id, amenity_name, category, rank, is_nearest,
     straight_line_km, driving_distance_km, driving_duration_min, threshold_km)
VALUES (:listing_id, :listing_node_id, :amenity_id, :amenity_name, :category, :rank, :is_nearest,
        :straight_line_km, :driving_distance_km, :driving_duration_min, :threshold_km)
ON CONFLICT (listing_node_id, amenity_id) DO UPDATE SET
    category = EXCLUDED.category, rank = EXCLUDED.rank, is_nearest = EXCLUDED.is_nearest,
    straight_line_km = EXCLUDED.straight_line_km, driving_distance_km = EXCLUDED.driving_distance_km,
    driving_duration_min = EXCLUDED.driving_duration_min, threshold_km = EXCLUDED.threshold_km
"""

_schema_state = {"is_ready": False}


def store_amenities(listing_id: str, amenities: List[NearbyAmenity]) -> None:
    """Replace a listing's rows in listing_amenity_distances, in one transaction.

    Args:
        listing_id: The listing's listing_id (search joins on it as text).
        amenities: Its nearest amenities; empty removes them.
    """
    rows = [{
        "listing_id": listing_id, "listing_node_id": listing_id, "amenity_id": item.amenity_id, "amenity_name": item.name,
        "category": item.category, "rank": item.rank, "is_nearest": item.rank == 1, "straight_line_km": item.straight_line_km,
        "driving_distance_km": item.driving_distance_km, "driving_duration_min": item.driving_duration_min,
        "threshold_km": item.threshold_km,
    } for item in amenities]
    with postgres_client.engine.begin() as connection:
        connection.execute(text("DELETE FROM listing_amenity_distances WHERE listing_id = :listing_id"), {"listing_id": listing_id})
        if rows:
            connection.execute(text(INSERT_AMENITY), rows)


def ensure_graph_schema() -> bool:
    """Create the graph's constraints and indexes once per process (no catalog import does it now).

    Returns:
        bool: Whether the schema is in place; False when Neo4j is disabled or unreachable.
    """
    if _schema_state["is_ready"]:
        return True
    for statement in SCHEMA_STATEMENTS:
        # Schema changes cannot share a transaction with each other's data, so one each.
        if not graph_repository.write([(statement, {})]):
            return False
    _schema_state["is_ready"] = True
    return True


def enrich_row(row: Dict[str, Any]) -> bool:
    """Enrich one listing row and record it as done when everything was written.

    Args:
        row: A properties row with LISTING_COLUMNS.

    Returns:
        bool: True when done; False when the graph is enabled but unreachable (retried later).
    """
    submission = row.get("submission")
    if isinstance(submission, str):
        row = {**row, "submission": json.loads(submission)}
    listing_id = str(row["listing_id"])
    coordinates = parse_coordinates(row.get("latitude_longitude"))
    amenities = amenity_reference().nearest(*coordinates) if coordinates else []
    store_amenities(listing_id, amenities)
    if graph_repository.enabled:
        if not ensure_graph_schema() or not graph_repository.write(listing_statements(row, coordinates, amenities)):
            logger.warning("Neo4j unavailable; listing {} is added to the graph on a later pass", listing_id)
            return False
    postgres_client.execute_write(
        "UPDATE properties SET enriched_coordinates = :coordinates WHERE id = :id",
        coordinates=row.get("latitude_longitude") or "", id=row["id"])
    return True


def enrich_due_listings(batch_size: int = BATCH_SIZE) -> Dict[str, int]:
    """Run one pass: enrich listings never enriched or whose coordinates changed since.

    Args:
        batch_size: Most listings per pass.

    Returns:
        dict: {"enriched", "postponed", "failed"} counts.
    """
    counts = {"enriched": 0, "postponed": 0, "failed": 0}
    for row in postgres_client.fetch_mappings(SELECT_DUE, limit=batch_size):
        try:
            counts["enriched" if enrich_row(dict(row)) else "postponed"] += 1
        except Exception:  # noqa: BLE001 - one bad listing must not stop the others
            logger.exception("Enriching listing {} failed", row["id"])
            counts["failed"] += 1
        if counts["postponed"]:
            break  # Neo4j is down: the rest would only wait on it too.
    return counts


def enrich_pending(is_startup: bool, batch_size: int = BATCH_SIZE) -> PassResult:
    """Enrich a batch of due listings (one pass of the step).

    Args:
        is_startup: Unused: the startup pass does the same work.
        batch_size: Most listings per pass.

    Returns:
        PassResult: done counts enriched listings; is_failed when Neo4j did not answer.
    """
    counts = enrich_due_listings(batch_size)
    if counts["enriched"]:
        # The dashboard counts listings in the graph.
        dashboard_refresher.request()
    handled = counts["enriched"] + counts["failed"]
    # A listing that failed stays due and comes first again: only progress justifies another pass at once.
    return PassResult(done=counts["enriched"], has_more=handled == batch_size and counts["enriched"] > 0,
                      is_failed=counts["postponed"] > 0,
                      details={key: value for key, value in counts.items() if value and key != "enriched"})


enrichment_step = BackgroundStep("enrichment", ADVISORY_LOCK_KEY, enrich_pending)
