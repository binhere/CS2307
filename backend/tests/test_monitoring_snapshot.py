"""The stored data dashboard snapshot: when it is rebuilt, what is stored, and what the API serves."""

import asyncio
import threading
import unittest
from contextlib import contextmanager
from datetime import date
from unittest.mock import MagicMock, call, patch

from src.api.v1.endpoints.monitoring import view_monitoring
from src.services.inference.price_prediction import PriceModelUnavailableError
from src.services.monitoring import dashboard_refresh, service
from src.services.monitoring.dashboard_refresh import DashboardRefresher


class RefresherTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.rebuild = MagicMock(return_value=0.1)
        patcher = patch.object(dashboard_refresh, "rebuild_snapshot", self.rebuild)
        patcher.start()
        self.addCleanup(patcher.stop)

    async def test_the_first_start_builds_only_when_nothing_is_stored(self):
        refresher = DashboardRefresher(debounce_seconds=10)
        refresher.start()
        await asyncio.sleep(0.05)
        self.assertEqual(self.rebuild.call_args_list, [call(True)])
        await refresher.stop()

    async def test_a_burst_of_changes_leads_to_one_rebuild_after_the_last(self):
        refresher = DashboardRefresher(debounce_seconds=0.1)
        refresher.start()
        await asyncio.sleep(0.02)
        for _ in range(5):  # a zip upload: posted, embedded, geocoded…
            refresher.request()
            await asyncio.sleep(0.03)
        self.assertEqual(self.rebuild.call_count, 1)  # only the startup check so far
        await asyncio.sleep(0.2)
        self.assertEqual(self.rebuild.call_args_list, [call(True), call(False)])
        await refresher.stop()

    async def test_a_new_model_rebuilds_at_once(self):
        refresher = DashboardRefresher(debounce_seconds=10)
        refresher.start()
        refresher.request()
        refresher.request(is_immediate=True)
        await asyncio.sleep(0.05)
        self.assertEqual(self.rebuild.call_args_list, [call(True), call(False)])
        await refresher.stop()

    async def test_requests_from_worker_threads_are_accepted(self):
        refresher = DashboardRefresher(debounce_seconds=0.05)
        refresher.start()
        worker = threading.Thread(target=refresher.request)  # background tasks and jobs run in threads
        worker.start()
        worker.join()
        await asyncio.sleep(0.15)
        self.assertEqual(self.rebuild.call_args_list, [call(True), call(False)])
        await refresher.stop()

    async def test_before_start_and_after_stop_requests_are_ignored(self):
        refresher = DashboardRefresher(debounce_seconds=0.05)
        refresher.request()
        refresher.start()
        await asyncio.sleep(0.02)  # the startup check runs
        refresher.request()
        await refresher.stop()
        refresher.request()
        await asyncio.sleep(0.1)
        self.assertEqual(self.rebuild.call_args_list, [call(True)])


class RebuildTests(unittest.TestCase):
    @contextmanager
    def lock(self):
        """Stand in for the advisory-lock connection; yields the connection mock."""
        connection = MagicMock()
        pooled = MagicMock()
        pooled.__enter__.return_value.execution_options.return_value = connection
        with patch.object(dashboard_refresh.postgres_client, "engine", MagicMock(connect=MagicMock(return_value=pooled))):
            yield connection

    def test_a_rebuild_holds_the_lock_and_stores_a_snapshot(self):
        with self.lock() as connection, patch.object(service, "build_and_store_snapshot") as build:
            self.assertIsNotNone(dashboard_refresh.rebuild_snapshot())
        build.assert_called_once_with()
        statements = [str(item.args[0]) for item in connection.execute.call_args_list]
        self.assertIn("pg_advisory_lock", statements[0])
        self.assertIn("pg_advisory_unlock", statements[-1])

    def test_the_startup_check_leaves_a_stored_snapshot_alone(self):
        with self.lock(), patch.object(service.repository, "has_snapshot", return_value=True), \
                patch.object(service, "build_and_store_snapshot") as build:
            self.assertIsNone(dashboard_refresh.rebuild_snapshot(is_only_when_missing=True))
        build.assert_not_called()
        with self.lock(), patch.object(service.repository, "has_snapshot", return_value=False), \
                patch.object(service, "build_and_store_snapshot") as build:
            self.assertIsNotNone(dashboard_refresh.rebuild_snapshot(is_only_when_missing=True))
        build.assert_called_once_with()

    def test_the_stored_snapshot_is_json_ready_and_measures_the_newest_model(self):
        prediction = MagicMock()
        with patch.object(service, "price_prediction_service", prediction), \
                patch.object(service, "build_snapshot", return_value={"quality": {"day": date(2026, 12, 1)}}), \
                patch.object(service.repository, "save_snapshot") as save:
            stored = service.build_and_store_snapshot()
        prediction.served_model.assert_called_once_with(is_forced=True)
        self.assertEqual(stored["quality"]["day"], "2026-12-01")
        save.assert_called_once_with(service.SNAPSHOT_NAME, stored)

    def test_without_any_model_the_snapshot_is_still_built(self):
        prediction = MagicMock()
        prediction.served_model.side_effect = PriceModelUnavailableError()
        with patch.object(service, "price_prediction_service", prediction), \
                patch.object(service, "build_snapshot", return_value={"model": None}), \
                patch.object(service.repository, "save_snapshot") as save:
            service.build_and_store_snapshot()
        save.assert_called_once()


class ApiTests(unittest.TestCase):
    def test_the_api_serves_the_stored_snapshot_without_building_one(self):
        with patch.object(service.repository, "fetch_snapshot", return_value={"kpis": {"listings": 3}}), \
                patch.object(service, "build_snapshot") as build:
            body = asyncio.run(view_monitoring.view_monitoring())
        self.assertEqual(body["data"]["kpis"]["listings"], 3)
        build.assert_not_called()

    def test_before_the_first_snapshot_the_api_says_so(self):
        with patch.object(service.repository, "fetch_snapshot", return_value=None):
            response = asyncio.run(view_monitoring.view_monitoring())
        self.assertEqual(response.status_code, 503)
        self.assertIn(b"SNAPSHOT_PENDING", response.body)


if __name__ == "__main__":
    unittest.main()
