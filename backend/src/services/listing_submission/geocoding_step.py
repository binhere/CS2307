"""Fill in the coordinates of posted listings that came without them, in the background.

A zip upload holds many listings, usually with a street but no coordinates. Looking each one up
while posting would hold the upload a second per listing (the public Nominatim server allows one
request per second), so the backend does it afterwards: posting a listing asks this step for a pass,
and a pass takes a batch of user-posted listings with neither coordinates nor a lookup outcome, asks
the geocoder for their street (then their project), and stores the point when it lies in or near the
listing's ward. The outcome goes to properties.geocoding_status, so an address that cannot be found
is not asked again. Found coordinates ask the enrichment step and the dashboard for a pass. When the
geocoder does not answer, the step retries with a growing delay. The step's advisory lock lets one
backend process look up at a time, so several replicas still send at most one request per second
together. GEOCODING_ENABLED=false turns the step off (local runs that must not call Nominatim).
"""

from __future__ import annotations

import json
from collections import Counter
from typing import Any, Dict, List, Optional, Protocol, Tuple

import requests
from loguru import logger

from src.services.background_step import BackgroundStep, PassResult
from src.services.listing_enrichment.service import enrichment_step
from src.services.monitoring.dashboard_refresh import dashboard_refresher
from src.services.listing_submission.geography import address_reference
from src.services.listing_submission.geocoding import NominatimGeocoder
from src.settings.config import config_value
from src.settings.event import postgres_client

BATCH_SIZE = 100
# Any constant works as long as every backend process uses the same one.
ADVISORY_LOCK_KEY = 2307_0008
CITY_NAME = "Thành phố Hồ Chí Minh"

SELECT_LISTINGS_WITHOUT_COORDINATES = """
SELECT id, submission FROM properties
WHERE source = 'user' AND latitude_longitude IS NULL AND geocoding_status IS NULL
ORDER BY id
LIMIT :limit
"""
# COALESCE keeps coordinates that arrived some other way while the lookup was running.
UPDATE_LISTING_COORDINATES = """
UPDATE properties
SET geocoding_status = :status, latitude_longitude = COALESCE(latitude_longitude, :coordinates)
WHERE id = :id
"""


class Geocoder(Protocol):
    """Anything that finds (latitude, longitude) for a free-text address, like NominatimGeocoder."""

    def search(self, query: str) -> Optional[Tuple[float, float]]:
        ...


def address_queries(submission: Dict[str, Any], ward_name: str) -> List[str]:
    """The addresses to try for a listing, best first.

    Args:
        submission: The listing as validated (properties.submission).
        ward_name: Its official ward name.

    Returns:
        list: "street, ward, city", then "project, ward, city"; empty when the listing names neither.
    """
    metadata = submission.get("metadata") or {}
    places: List[str] = []
    for field in ("street", "project"):
        value = metadata.get(field)
        if isinstance(value, str) and value.strip() and value.strip() not in places:
            places.append(value.strip())
    return [f"{place}, {ward_name}, {CITY_NAME}" for place in places]


def locate_listing(submission: Dict[str, Any], geocoder: Geocoder) -> Tuple[str, Optional[Tuple[float, float]]]:
    """Look up one listing's coordinates from its address.

    Args:
        submission: The listing as validated (properties.submission).
        geocoder: Answers address queries.

    Returns:
        tuple: (status, coordinates). status is "found" with (latitude, longitude) rounded to 7
        decimals, or one of "not_found", "outside_ward" (the geocoder answered with a point away
        from the listing's ward, which is ignored), "no_address" (no street or project) and
        "unknown_ward", each with None.

    Raises:
        requests.RequestException: The geocoder could not be reached; nothing is decided.
    """
    reference = address_reference()
    ward = reference.ward_by_name.get(submission.get("ward") or "")
    if ward is None:
        return "unknown_ward", None
    queries = address_queries(submission, ward.name)
    if not queries:
        return "no_address", None
    status = "not_found"
    for query in queries:
        result = geocoder.search(query)
        if result is None:
            continue
        if reference.is_near_ward(ward, *result):
            return "found", (round(result[0], 7), round(result[1], 7))
        status = "outside_ward"
    return status, None


def fill_missing_coordinates(geocoder: Geocoder, batch_size: int = BATCH_SIZE) -> Dict[str, int]:
    """Run one pass: look up a batch of posted listings without coordinates and store the outcomes.

    Args:
        geocoder: Answers address queries.
        batch_size: Most listings to look up in this pass.

    Returns:
        dict: Outcome -> number of listings. "unavailable" counts the listing at which the geocoder
        failed; the pass stops there and that listing and the rest are retried next time.
    """
    rows = postgres_client.fetch_mappings(SELECT_LISTINGS_WITHOUT_COORDINATES, limit=batch_size)
    outcomes: Counter = Counter()
    for row in rows:
        submission = row["submission"]
        if isinstance(submission, str):
            submission = json.loads(submission)
        try:
            status, coordinates = locate_listing(submission or {}, geocoder)
        except requests.RequestException:
            logger.warning("The geocoder is unavailable; listing {} and the rest wait for the next pass", row["id"])
            outcomes["unavailable"] += 1
            break
        postgres_client.execute_write(
            UPDATE_LISTING_COORDINATES, id=row["id"], status=status,
            coordinates=f"{coordinates[0]}, {coordinates[1]}" if coordinates else None)
        outcomes[status] += 1
    return dict(outcomes)


def is_geocoding_enabled() -> bool:
    """Whether the step may call the geocoder, from GEOCODING_ENABLED (default true).

    Returns:
        bool: False for "false", "0", "no" or "off".
    """
    return str(config_value("GEOCODING_ENABLED", "true")).strip().lower() not in {"false", "0", "no", "off"}


def locate_pending(geocoder: Geocoder, batch_size: int = BATCH_SIZE) -> PassResult:
    """Look up a batch of listings without coordinates (one pass of the step).

    Args:
        geocoder: Answers address queries; kept across passes so its cache and pacing carry over.
        batch_size: Most listings to look up in this pass.

    Returns:
        PassResult: done counts listings with an outcome; is_failed when the geocoder stopped
        answering; details holds the outcome counts.
    """
    outcomes = fill_missing_coordinates(geocoder, batch_size)
    if outcomes.get("found"):
        # The new points give the listings amenities and graph places, and the dashboard measures them.
        enrichment_step.request()
        dashboard_refresher.request()
    is_failed = bool(outcomes.get("unavailable"))
    done = sum(count for outcome, count in outcomes.items() if outcome != "unavailable")
    return PassResult(done=done, has_more=done == batch_size, is_failed=is_failed, details=outcomes)


def build_geocoding_step(geocoder: Optional[Geocoder] = None) -> BackgroundStep:
    """Create the step around one geocoder, so its cache and its one-request-per-second pacing last.

    Args:
        geocoder: The geocoder to use; Nominatim when omitted.

    Returns:
        BackgroundStep: The geocoding step.
    """
    shared_geocoder = geocoder or NominatimGeocoder()
    return BackgroundStep("geocoding", ADVISORY_LOCK_KEY, lambda is_startup: locate_pending(shared_geocoder),
                          is_enabled=is_geocoding_enabled)


geocoding_step = build_geocoding_step()
