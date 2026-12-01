"""Database access for the data dashboard: the listing rows it measures, the record of the last
catalog load, and the stored snapshot the API serves."""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from sqlalchemy.exc import ProgrammingError

from src.settings.event import postgres_client

# Only what the dashboard measures; the long text columns are reduced to their length.
CATALOG_QUERY = """
    SELECT id, listing_id, title, property_type, district, price_range, area, bedrooms, bathrooms,
           latitude_longitude, legal_status, furnishing, house_direction, posted_date,
           COALESCE(jsonb_array_length(images), 0) AS image_count,
           COALESCE(length(description), 0) AS description_length,
           embedding IS NOT NULL AS has_embedding
    FROM properties
    WHERE is_active = true AND is_deleted = false
"""

CATALOG_IMPORT_QUERY = """
    SELECT seed_version, loaded_at FROM catalog_imports WHERE name = 'catalog'
"""

SNAPSHOT_EXISTS_QUERY = "SELECT 1 FROM monitoring_snapshots WHERE name = :name"
SNAPSHOT_QUERY = "SELECT snapshot FROM monitoring_snapshots WHERE name = :name"
SAVE_SNAPSHOT_QUERY = """
    INSERT INTO monitoring_snapshots (name, snapshot, built_at)
    VALUES (:name, CAST(:snapshot AS jsonb), now())
    ON CONFLICT (name) DO UPDATE SET snapshot = EXCLUDED.snapshot, built_at = EXCLUDED.built_at
"""


def fetch_catalog_rows() -> List[Dict]:
    """Every active listing with the columns the dashboard measures.

    Returns:
        list: one dict per listing.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: the database is unavailable; the API answers 503.
    """
    return [dict(row) for row in postgres_client.fetch_mappings(CATALOG_QUERY)]


def fetch_catalog_import() -> Optional[Dict]:
    """When the seed last loaded the catalog, and which seed image it was.

    Returns:
        dict | None: seed_version and loaded_at, or None when no seed has loaded this database
        (a local database filled by build_search_index.py, or one migrated before revision 0006).
    """
    try:
        rows = postgres_client.fetch_mappings(CATALOG_IMPORT_QUERY)
    except ProgrammingError:
        # The table only exists from migration 0006 on.
        return None
    return dict(rows[0]) if rows else None


def has_snapshot(name: str) -> bool:
    """Whether a snapshot has been stored (false only before the first build after the first deploy).

    Args:
        name: The snapshot's name.

    Returns:
        bool: True when the row exists.
    """
    return bool(postgres_client.fetch_mappings(SNAPSHOT_EXISTS_QUERY, name=name))


def fetch_snapshot(name: str) -> Optional[Dict[str, Any]]:
    """The stored snapshot, as the API returns it.

    Args:
        name: The snapshot's name.

    Returns:
        dict | None: The snapshot, or None when none has been stored yet.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: the database is unavailable; the API answers 503.
    """
    rows = postgres_client.fetch_mappings(SNAPSHOT_QUERY, name=name)
    return rows[0]["snapshot"] if rows else None


def save_snapshot(name: str, snapshot: Dict[str, Any]) -> None:
    """Store a freshly built snapshot, replacing the previous one.

    Args:
        name: The snapshot's name.
        snapshot: A JSON-ready dict (dates already turned into strings).
    """
    postgres_client.execute_write(SAVE_SNAPSHOT_QUERY, name=name, snapshot=json.dumps(snapshot))
