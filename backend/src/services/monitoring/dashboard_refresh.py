"""Rebuild the stored data dashboard snapshot when what it measures changes, and only then.

The steps that change it call `dashboard_refresher.request()`: posting a listing, the embedding,
geocoding and enrichment steps after a pass that changed something, and a training run that deploys
a model (`is_immediate=True`). It is a debounced BackgroundStep: a zip upload and its processing lead
to one rebuild DEBOUNCE_SECONDS after the last change. At startup the snapshot is built only when
none is stored (the first deploy). Changes made outside the backend, such as direct database writes,
are deliberately not watched.
"""

from __future__ import annotations

from src.services.background_step import BackgroundStep, PassResult

DEBOUNCE_SECONDS = 60
ADVISORY_LOCK_KEY = 2307_0012


def rebuild_snapshot(is_startup: bool) -> PassResult:
    """Build the dashboard snapshot and store it (one pass of the step).

    Args:
        is_startup: The startup pass, which builds only when no snapshot is stored yet.

    Returns:
        PassResult: done is 1 when a snapshot was built, 0 when the startup pass found one.
    """
    # Imported here: the dashboard pulls in the price model and the graph client, which the callers
    # (listing storage, geocoding, training) must not import at module load.
    from src.services.monitoring import repository, service

    if is_startup and repository.has_snapshot(service.SNAPSHOT_NAME):
        return PassResult()
    service.build_and_store_snapshot()
    return PassResult(done=1)


dashboard_refresher = BackgroundStep(
    "dashboard snapshot", ADVISORY_LOCK_KEY, rebuild_snapshot, delay_seconds=DEBOUNCE_SECONDS, is_debounced=True)
