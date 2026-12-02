"""BackgroundStep: how requests become passes, how passes follow each other, retry, and the lock."""

import asyncio
import threading
import unittest
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

from src.services import background_step
from src.services.background_step import BackgroundStep, PassResult


class FakePasses:
    """Records each pass (True for the startup pass) and answers with queued results."""

    def __init__(self, *results):
        self.calls = []
        self.results = list(results)

    def __call__(self, is_startup):
        self.calls.append(is_startup)
        return self.results.pop(0) if self.results else PassResult()


def make_step(passes, **options):
    """A step whose passes skip the database lock, so only the timing is under test."""
    step = BackgroundStep("test", 1, passes, **options)
    step._run_locked_pass = passes
    return step


class TimingTests(unittest.IsolatedAsyncioTestCase):
    async def test_the_startup_pass_runs_at_once(self):
        passes = FakePasses()
        step = make_step(passes, delay_seconds=10)
        step.start()
        await asyncio.sleep(0.05)
        self.assertEqual(passes.calls, [True])
        await step.stop()

    async def test_a_throttled_burst_starts_one_pass_after_the_first_request(self):
        passes = FakePasses()
        step = make_step(passes, delay_seconds=0.1)
        step.start()
        await asyncio.sleep(0.02)
        for _ in range(6):  # an upload keeps posting
            step.request()
            await asyncio.sleep(0.03)
        # The first request planned a pass 0.1 s later; later requests did not push it back.
        self.assertEqual(passes.calls, [True, False])
        await step.stop()

    async def test_a_debounced_burst_starts_one_pass_after_the_last_request(self):
        passes = FakePasses()
        step = make_step(passes, delay_seconds=0.1, is_debounced=True)
        step.start()
        await asyncio.sleep(0.02)
        for _ in range(6):
            step.request()
            await asyncio.sleep(0.03)
        self.assertEqual(passes.calls, [True])
        await asyncio.sleep(0.15)
        self.assertEqual(passes.calls, [True, False])
        await step.stop()

    async def test_an_urgent_request_runs_at_once(self):
        passes = FakePasses()
        step = make_step(passes, delay_seconds=10, is_debounced=True)
        step.start()
        step.request()
        step.request(is_immediate=True)
        await asyncio.sleep(0.05)
        self.assertEqual(passes.calls, [True, False])
        await step.stop()

    async def test_a_full_batch_runs_the_next_pass_at_once(self):
        passes = FakePasses(PassResult(done=20, has_more=True), PassResult(done=20, has_more=True), PassResult(done=3))
        step = make_step(passes, delay_seconds=10)
        step.start()
        await asyncio.sleep(0.05)
        self.assertEqual(passes.calls, [True, False, False])
        await step.stop()

    async def test_a_request_during_a_pass_leads_to_another_pass(self):
        release = threading.Event()

        def slow_pass(is_startup):
            release.wait(1)
            return PassResult(done=1)

        passes = FakePasses()
        step = make_step(lambda is_startup: passes(is_startup) if not is_startup else slow_pass(is_startup), delay_seconds=0.05)
        step.start()
        await asyncio.sleep(0.02)
        step.request()  # arrives while the startup pass runs
        release.set()
        await asyncio.sleep(0.15)
        self.assertEqual(passes.calls, [False])
        await step.stop()

    async def test_items_put_aside_are_looked_at_again_when_the_pass_asks(self):
        passes = FakePasses(PassResult(done=2, retry_after_seconds=0.05), PassResult(done=1))
        step = make_step(passes, delay_seconds=10)
        step.start()
        await asyncio.sleep(0.03)
        self.assertEqual(passes.calls, [True])
        await asyncio.sleep(0.05)
        self.assertEqual(passes.calls, [True, False])
        await step.stop()

    async def test_a_failed_pass_is_retried_with_a_growing_delay(self):
        passes = FakePasses(PassResult(is_failed=True), PassResult(is_failed=True), PassResult(done=5))
        with patch.object(background_step, "RETRY_DELAYS_SECONDS", (0.05, 0.1)):
            step = make_step(passes, delay_seconds=10)
            step.start()
            await asyncio.sleep(0.03)
            self.assertEqual(len(passes.calls), 1)
            await asyncio.sleep(0.05)
            self.assertEqual(len(passes.calls), 2)  # first retry after 0.05 s
            await asyncio.sleep(0.05)
            self.assertEqual(len(passes.calls), 2)  # the second waits 0.1 s
            await asyncio.sleep(0.07)
            self.assertEqual(len(passes.calls), 3)
            await step.stop()

    async def test_a_pass_that_raises_counts_as_failed(self):
        passes = FakePasses()

        def broken(is_startup):
            passes(is_startup)
            raise RuntimeError("database down")

        with patch.object(background_step, "RETRY_DELAYS_SECONDS", (0.05,)):
            step = make_step(broken, delay_seconds=10)
            step.start()
            await asyncio.sleep(0.08)
            self.assertEqual(passes.calls, [True, False])
            await step.stop()

    async def test_requests_from_worker_threads_are_accepted(self):
        passes = FakePasses()
        step = make_step(passes, delay_seconds=0.05)
        step.start()
        await asyncio.sleep(0.02)
        worker = threading.Thread(target=step.request)  # background tasks and steps run in threads
        worker.start()
        worker.join()
        await asyncio.sleep(0.1)
        self.assertEqual(passes.calls, [True, False])
        await step.stop()

    async def test_requests_before_start_after_stop_or_while_off_are_ignored(self):
        passes = FakePasses()
        step = make_step(passes, delay_seconds=0.02)
        step.request()
        step.start()
        await asyncio.sleep(0.02)
        await step.stop()
        step.request()
        off = make_step(passes, delay_seconds=0.02, is_enabled=lambda: False)
        off.start()
        off.request()
        await asyncio.sleep(0.06)
        self.assertEqual(passes.calls, [True])


class LockTests(unittest.TestCase):
    @contextmanager
    def lock(self, is_free=True):
        """Stand in for the advisory-lock connection; yields the connection mock."""
        connection = MagicMock()
        connection.execute.return_value.scalar.return_value = is_free
        pooled = MagicMock()
        pooled.__enter__.return_value.execution_options.return_value = connection
        with patch.object(background_step.postgres_client, "engine", MagicMock(connect=MagicMock(return_value=pooled))):
            yield connection

    def test_a_pass_holds_the_steps_lock_and_releases_it(self):
        passes = FakePasses(PassResult(done=1))
        step = BackgroundStep("test", 2307_9999, passes)
        with self.lock() as connection:
            self.assertEqual(step._run_locked_pass(False).done, 1)
        statements = [str(item.args[0]) for item in connection.execute.call_args_list]
        self.assertIn("pg_try_advisory_lock", statements[0])
        self.assertIn("pg_advisory_unlock", statements[-1])
        self.assertEqual(connection.execute.call_args_list[0].args[1], {"key": 2307_9999})

    def test_a_lock_held_elsewhere_skips_the_pass(self):
        passes = FakePasses()
        step = BackgroundStep("test", 2307_9999, passes)
        with self.lock(is_free=False):
            self.assertIsNone(step._run_locked_pass(False))
        self.assertEqual(passes.calls, [])


if __name__ == "__main__":
    unittest.main()
