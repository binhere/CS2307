"""Rebuild the stored data dashboard snapshot when what it measures changes, and only then.

The places that change it call `dashboard_refresher.request()`:

- a listing is posted (the form or one listing of a zip upload);
- a posted listing's embedding is stored;
- the geocoding job finds coordinates;
- a training run deploys a model (`is_immediate=True`).

A zip upload posts one listing per request, and each is embedded and geocoded afterwards, so data
changes are gathered: the rebuild runs DEBOUNCE_SECONDS after the last of them, once the upload and
its processing are done. A newly deployed model rebuilds at once. At startup the snapshot is built
only when none is stored (the first deploy). Changes made outside the backend, such as direct
database writes, are deliberately not watched.

A PostgreSQL advisory lock keeps two processes from building at the same time; a build that finds
the lock taken waits for it, so the later build sees the later data.
"""

from __future__ import annotations

import asyncio
import time
from typing import Optional, Set

from loguru import logger
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from src.settings.event import postgres_client

DEBOUNCE_SECONDS = 60
ADVISORY_LOCK_KEY = 2307_0012


def rebuild_snapshot(is_only_when_missing: bool = False) -> Optional[float]:
    """Build the dashboard snapshot and store it, one process at a time.

    Args:
        is_only_when_missing: Build only when no snapshot is stored yet (the startup check).

    Returns:
        float | None: Seconds the build took, or None when nothing was built.
    """
    # Imported here: the dashboard pulls in the price model and the graph client, which the callers
    # (listing storage, geocoding, training) must not import at module load.
    from src.services.monitoring import repository, service

    with postgres_client.engine.connect() as pooled_connection:
        # The lock belongs to the session; autocommit keeps the connection from idling in a transaction.
        connection = pooled_connection.execution_options(isolation_level="AUTOCOMMIT")
        connection.execute(text("SELECT pg_advisory_lock(:key)"), {"key": ADVISORY_LOCK_KEY})
        try:
            if is_only_when_missing and repository.has_snapshot(service.SNAPSHOT_NAME):
                return None
            started = time.monotonic()
            service.build_and_store_snapshot()
            return time.monotonic() - started
        finally:
            connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": ADVISORY_LOCK_KEY})


class DashboardRefresher:
    """Gathers rebuild requests from any thread and runs the rebuild on the application's event loop."""

    def __init__(self, debounce_seconds: float = DEBOUNCE_SECONDS) -> None:
        self.debounce_seconds = debounce_seconds
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._timer: Optional[asyncio.TimerHandle] = None
        self._tasks: Set[asyncio.Task] = set()

    def start(self) -> None:
        """Bind to the running event loop and build the first snapshot when none is stored."""
        self._loop = asyncio.get_running_loop()
        self._launch(is_only_when_missing=True)

    async def stop(self) -> None:
        """Drop a pending rebuild and wait for a running one to be cancelled."""
        # Unbound first, so a request already queued on the loop schedules nothing while this waits.
        self._loop = None
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None
        for task in list(self._tasks):
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)

    def request(self, is_immediate: bool = False) -> None:
        """Ask for a rebuild. Safe to call from request handlers, background tasks and worker threads.

        Args:
            is_immediate: Rebuild now (a new model was deployed); otherwise DEBOUNCE_SECONDS after
                the last request, so a burst of changes leads to one rebuild.

        Returns:
            None. Before start() (scripts, tests) the request is ignored.
        """
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        loop.call_soon_threadsafe(self._schedule, is_immediate)

    def _schedule(self, is_immediate: bool) -> None:
        """On the event loop: replace any pending rebuild with one after the delay."""
        if self._loop is None:
            return
        if self._timer is not None:
            self._timer.cancel()
        self._timer = self._loop.call_later(0 if is_immediate else self.debounce_seconds, self._launch)

    def _launch(self, is_only_when_missing: bool = False) -> None:
        """On the event loop: start a rebuild task."""
        self._timer = None
        if self._loop is None:
            return
        task = self._loop.create_task(self._rebuild(is_only_when_missing))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _rebuild(self, is_only_when_missing: bool) -> None:
        """Run the rebuild off the event loop and log the outcome; a failure waits for the next request."""
        try:
            seconds = await run_in_threadpool(rebuild_snapshot, is_only_when_missing)
            if seconds is not None:
                logger.info("Rebuilt the data dashboard snapshot in {:.1f} s", seconds)
        except Exception:
            logger.exception("Rebuilding the data dashboard snapshot failed")


dashboard_refresher = DashboardRefresher()
