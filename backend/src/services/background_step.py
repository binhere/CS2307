"""One shared way to run background work that is driven by events, not by polling.

Each step of the work done after a listing is posted (embedding, geocoding, enrichment) and the data
dashboard rebuild is a BackgroundStep. Its rules:

- Work starts when something asks for it: `request()` may be called from request handlers,
  background tasks and worker threads. Nothing polls the database on a timer.
- Requests close together are gathered. A step either starts `delay_seconds` after the first request
  of a burst (`is_debounced=False`: an upload is embedded while it continues), or after the last one
  (`is_debounced=True`: the dashboard is rebuilt once the burst is over).
- A pass handles a batch. When the batch was full, the next pass starts at once; when a request
  arrives while a pass runs, another pass follows it.
- When a service the step needs does not answer (the embedding service, Nominatim, Neo4j), the step
  tries again after RETRY_DELAYS_SECONDS, growing up to 30 minutes, until a pass succeeds.
- A pass that put items aside after they failed says when to look at them again
  (`retry_after_seconds`); the step plans that pass unless an earlier one is already due.
- At startup every step runs one pass, to finish work left over from before a restart.
- A PostgreSQL advisory lock per step keeps two backend processes from running the same step at once;
  a pass that finds the lock taken is retried after `delay_seconds`.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Optional, Set

from loguru import logger
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from src.settings.event import postgres_client

RETRY_DELAYS_SECONDS = (60, 120, 300, 600, 1800)


@dataclass
class PassResult:
    """What one pass of a step did.

    Attributes:
        done: Items finished in this pass.
        has_more: The batch was full, so more work is waiting: run another pass at once.
        is_failed: A service the step needs did not answer: retry later with a growing delay.
        details: Counts for the log, such as {"found": 3, "not_found": 1}.
        retry_after_seconds: Items were put aside after failing: run a pass again after this delay.
    """

    done: int = 0
    has_more: bool = False
    is_failed: bool = False
    details: Dict[str, Any] = field(default_factory=dict)
    retry_after_seconds: Optional[float] = None


class BackgroundStep:
    """Runs one step's passes on the application's event loop, in a worker thread, one at a time."""

    def __init__(self, name: str, lock_key: int, run_pass: Callable[[bool], PassResult], *,
                 delay_seconds: float = 5.0, is_debounced: bool = False,
                 is_enabled: Callable[[], bool] = lambda: True) -> None:
        """Describe a step.

        Args:
            name: Shown in the logs, e.g. "embedding".
            lock_key: Its PostgreSQL advisory lock key; unique among steps.
            run_pass: Does one pass; receives True for the startup pass. Runs in a worker thread.
            delay_seconds: Wait between a request and the pass it starts.
            is_debounced: Restart the wait on every request (start after the last of a burst).
            is_enabled: Read at start(); a disabled step ignores every request.
        """
        self.name = name
        self.lock_key = lock_key
        self.run_pass = run_pass
        self.delay_seconds = delay_seconds
        self.is_debounced = is_debounced
        self.is_enabled = is_enabled
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._timer: Optional[asyncio.TimerHandle] = None
        self._tasks: Set[asyncio.Task] = set()
        self._is_running = False
        # Delay of the pass requested while one runs (None: no request); urgent requests make it 0.
        self._delay_after_run: Optional[float] = None
        self._failure_count = 0

    def start(self) -> None:
        """Bind to the running event loop and run the startup pass, unless the step is disabled."""
        if not self.is_enabled():
            logger.info("Background step {} is turned off", self.name)
            return
        self._loop = asyncio.get_running_loop()
        self._launch(is_startup=True)

    async def stop(self) -> None:
        """Drop any planned pass and wait for a running one to be cancelled."""
        # Unbound first, so a request already queued on the loop plans nothing while this waits.
        self._loop = None
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None
        for task in list(self._tasks):
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)

    def request(self, is_immediate: bool = False) -> None:
        """Ask for a pass. Safe from any thread; ignored before start() and when the step is off.

        Args:
            is_immediate: Run as soon as possible instead of after delay_seconds.
        """
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        loop.call_soon_threadsafe(self._plan_requested_pass, is_immediate)

    def _plan_requested_pass(self, is_immediate: bool) -> None:
        """On the event loop: plan the pass a request asks for."""
        if self._loop is None:
            return
        if self._is_running:
            delay = 0 if is_immediate else self.delay_seconds
            self._delay_after_run = delay if self._delay_after_run is None else min(self._delay_after_run, delay)
            return
        if self._timer is not None:
            # Throttled steps keep the planned pass; debounced ones and urgent requests move it.
            if not (self.is_debounced or is_immediate):
                return
            self._timer.cancel()
        self._timer = self._loop.call_later(0 if is_immediate else self.delay_seconds, self._launch)

    def _plan(self, delay_seconds: float) -> None:
        """On the event loop: run a pass after a delay, replacing any planned one."""
        if self._loop is None:
            return
        if self._timer is not None:
            self._timer.cancel()
        self._timer = self._loop.call_later(delay_seconds, self._launch)

    def _launch(self, is_startup: bool = False) -> None:
        """On the event loop: start a pass now."""
        self._timer = None
        if self._loop is None:
            return
        self._is_running = True
        task = self._loop.create_task(self._run(is_startup))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _run(self, is_startup: bool) -> None:
        """Run one pass off the event loop and plan what follows from its result."""
        result: Optional[PassResult] = None
        started = time.monotonic()
        try:
            result = await run_in_threadpool(self._run_locked_pass, is_startup)
        except Exception:
            logger.exception("Background step {} failed", self.name)
            result = PassResult(is_failed=True)
        finally:
            self._is_running = False
        if result is None:
            # Another process holds the lock: look again shortly, its pass may not have seen our work.
            self._plan(self.delay_seconds)
            return
        if result.done or result.is_failed:
            logger.info("Background step {}: {} done in {:.1f} s{}{}", self.name, result.done, time.monotonic() - started,
                        f", {result.details}" if result.details else "", ", will retry" if result.is_failed else "")
        if result.is_failed:
            delay = RETRY_DELAYS_SECONDS[min(self._failure_count, len(RETRY_DELAYS_SECONDS) - 1)]
            self._failure_count += 1
            self._delay_after_run = None
            self._plan(delay)
            return
        self._failure_count = 0
        if result.has_more:
            self._plan(0)
        elif self._delay_after_run is not None:
            self._plan(self._delay_after_run)
        elif result.retry_after_seconds is not None:
            self._plan(result.retry_after_seconds)
        self._delay_after_run = None

    def _run_locked_pass(self, is_startup: bool) -> Optional[PassResult]:
        """In a worker thread: run the pass under the step's advisory lock.

        Returns:
            PassResult | None: The pass's result, or None when another process holds the lock.
        """
        with postgres_client.engine.connect() as pooled_connection:
            # The lock belongs to the session; autocommit keeps the connection from idling in a transaction.
            connection = pooled_connection.execution_options(isolation_level="AUTOCOMMIT")
            if not connection.execute(text("SELECT pg_try_advisory_lock(:key)"), {"key": self.lock_key}).scalar():
                return None
            try:
                return self.run_pass(is_startup)
            finally:
                connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": self.lock_key})
