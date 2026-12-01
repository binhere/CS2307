"""The stored data dashboard snapshot: when it is rebuilt, what is stored, and what the API serves."""

import asyncio
import unittest
from datetime import date
from unittest.mock import MagicMock, patch

from src.api.v1.endpoints.monitoring import view_monitoring
from src.services.inference.price_prediction import PriceModelUnavailableError
from src.services.monitoring import dashboard_refresh, service


class RebuildTests(unittest.TestCase):
    def test_the_startup_pass_leaves_a_stored_snapshot_alone(self):
        with patch.object(service.repository, "has_snapshot", return_value=True), \
                patch.object(service, "build_and_store_snapshot") as build:
            self.assertEqual(dashboard_refresh.rebuild_snapshot(is_startup=True).done, 0)
        build.assert_not_called()
        with patch.object(service.repository, "has_snapshot", return_value=False), \
                patch.object(service, "build_and_store_snapshot") as build:
            self.assertEqual(dashboard_refresh.rebuild_snapshot(is_startup=True).done, 1)
        build.assert_called_once_with()

    def test_a_requested_pass_always_rebuilds(self):
        with patch.object(service.repository, "has_snapshot") as has_snapshot, \
                patch.object(service, "build_and_store_snapshot") as build:
            self.assertEqual(dashboard_refresh.rebuild_snapshot(is_startup=False).done, 1)
        has_snapshot.assert_not_called()
        build.assert_called_once_with()

    def test_the_step_waits_for_a_burst_to_end(self):
        refresher = dashboard_refresh.dashboard_refresher
        self.assertTrue(refresher.is_debounced)
        self.assertEqual(refresher.delay_seconds, dashboard_refresh.DEBOUNCE_SECONDS)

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
