"""The embedding step: one listing at a time, a failed listing put aside so it never blocks the
others, and a retry with a growing delay only when the embedding service itself is down."""

import unittest
from unittest.mock import patch

from src.services.listing_submission import embedding_step
from src.services.listing_submission.embedding_step import embed_pending


class FakeModel:
    """Answers listing requests from one queue and probe requests from another (None = failed)."""

    model_name = "fake-embedding"

    def __init__(self, *answers, probes=()):
        self.answers = list(answers)
        self.probes = list(probes)
        self.listing_calls = 0
        self.probe_calls = 0

    def encode(self, texts, kind):
        assert len(texts) == 1  # one listing per request
        if kind == "query":
            assert texts == [embedding_step.PROBE_TEXT]
            self.probe_calls += 1
            return self.probes.pop(0)
        assert kind == "passage"
        self.listing_calls += 1
        return self.answers.pop(0)


class FakeDatabase:
    """Listings without a vector, by id; a stored vector removes the listing from the queue."""

    def __init__(self, listing_count):
        self.rows = [{"id": 9000000000 + index, "search_text": f"Căn hộ số {index}"} for index in range(listing_count)]
        self.writes = []
        self.selects = []

    def fetch_mappings(self, query, **parameters):
        assert "embedding IS NULL" in query and ":set_aside_ids" in query
        self.selects.append(parameters)
        stored_ids = {write["id"] for write in self.writes}
        waiting = [row for row in self.rows if row["id"] not in stored_ids and row["id"] not in parameters["set_aside_ids"]]
        return waiting[: parameters["limit"]]

    def execute_write(self, query, **parameters):
        self.writes.append(parameters)


class EmbedPendingTests(unittest.TestCase):
    def setUp(self):
        patcher = patch.dict(embedding_step.set_aside_listings, clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def run_pass(self, model, database, batch_size=3):
        with patch.object(embedding_step, "embedding_model", model), patch.object(embedding_step, "postgres_client", database), \
                patch.object(embedding_step.dashboard_refresher, "request") as dashboard:
            result = embed_pending(False, batch_size=batch_size)
        return result, dashboard

    def test_vectors_are_stored_one_listing_at_a_time_and_the_dashboard_is_told(self):
        database = FakeDatabase(3)
        result, dashboard = self.run_pass(FakeModel([[0.5, 0.25]], [[1.0, 0.0]], [[0.0, 1.0]]), database)
        self.assertEqual((result.done, result.has_more, result.is_failed), (3, True, False))
        self.assertEqual(database.writes[0]["embedding"], "[0.50000000,0.25000000]")
        self.assertEqual(database.writes[0]["model"], "fake-embedding")
        self.assertIsNone(result.retry_after_seconds)
        dashboard.assert_called_once_with()

    def test_two_slow_listings_at_the_front_no_longer_block_the_queue(self):
        # On the server two long listings timed out in a row, counted as an outage, and every retry
        # 30 minutes later picked the same two first: no listing was embedded for a whole night.
        database = FakeDatabase(3)
        model = FakeModel(None, None, [[1.0, 0.0]], probes=([[1.0]], [[1.0]]))
        result, _ = self.run_pass(model, database)
        self.assertEqual((result.done, result.is_failed, result.details), (1, False, {"set_aside": 2}))
        self.assertEqual([write["id"] for write in database.writes], [9000000002])
        self.assertAlmostEqual(result.retry_after_seconds, embedding_step.SET_ASIDE_SECONDS, delta=5)

    def test_the_next_pass_skips_listings_put_aside(self):
        database = FakeDatabase(3)
        self.run_pass(FakeModel(None, [[0.5, 0.25]], [[1.0, 0.0]], probes=([[1.0]],)), database)
        database.rows.append({"id": 9000000003, "search_text": "Nhà phố"})
        result, _ = self.run_pass(FakeModel([[0.0, 1.0]]), database)
        self.assertEqual(database.selects[-1]["set_aside_ids"], [9000000000])
        self.assertEqual((result.done, database.writes[-1]["id"]), (1, 9000000003))

    def test_a_silent_service_stops_the_pass_for_a_retry_and_moves_past_the_listing(self):
        database = FakeDatabase(3)
        model = FakeModel([[0.5, 0.25]], None, probes=(None,))
        result, dashboard = self.run_pass(model, database)
        self.assertEqual((result.done, result.has_more, result.is_failed), (1, False, True))
        self.assertEqual((model.listing_calls, model.probe_calls), (2, 1))
        self.assertIn(9000000001, embedding_step.set_aside_listings)
        dashboard.assert_called_once_with()  # the one stored vector still counts

    def test_a_listing_put_aside_comes_back_when_its_time_has_passed(self):
        database = FakeDatabase(1)
        with patch.object(embedding_step.time, "monotonic", return_value=1000.0):
            self.run_pass(FakeModel(None, probes=([[1.0]],)), database)
        with patch.object(embedding_step.time, "monotonic", return_value=1000.0 + embedding_step.SET_ASIDE_SECONDS + 1):
            result, _ = self.run_pass(FakeModel([[1.0, 0.0]]), database)
        self.assertEqual(result.done, 1)
        self.assertNotIn(9000000000, embedding_step.set_aside_listings)

    def test_the_wait_doubles_with_each_failure_up_to_a_day(self):
        delays = []
        for _ in range(8):
            embedding_step.set_aside(7, now=0.0)
            delays.append(embedding_step.set_aside_listings[7].retry_at)
        hour = embedding_step.SET_ASIDE_SECONDS
        self.assertEqual(delays[:4], [hour, 2 * hour, 4 * hour, 8 * hour])
        self.assertEqual(delays[-1], embedding_step.SET_ASIDE_LIMIT_SECONDS)

    def test_nothing_to_embed_is_a_quiet_pass(self):
        result, dashboard = self.run_pass(FakeModel(), FakeDatabase(0))
        self.assertEqual((result.done, result.has_more, result.is_failed), (0, False, False))
        dashboard.assert_not_called()


if __name__ == "__main__":
    unittest.main()
