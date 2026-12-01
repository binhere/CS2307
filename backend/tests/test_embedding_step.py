"""The embedding step: one listing at a time, a retry when the embedding service is down, and a
listing the service refuses skipped while the others go on."""

import unittest
from unittest.mock import patch

from src.services.listing_submission import embedding_step
from src.services.listing_submission.embedding_step import embed_pending


class FakeModel:
    """Answers encode() from a queue: a vector list, or None for a failed request."""

    model_name = "fake-embedding"

    def __init__(self, *answers):
        self.answers = list(answers)
        self.calls = 0

    def encode(self, texts, kind):
        assert kind == "passage" and len(texts) == 1  # one listing per request
        self.calls += 1
        return self.answers.pop(0)


class FakeDatabase:
    def __init__(self, listing_count):
        self.rows = [{"id": 9000000000 + index, "search_text": f"Căn hộ số {index}"} for index in range(listing_count)]
        self.writes = []

    def fetch_mappings(self, query, **parameters):
        assert "embedding IS NULL" in query
        return self.rows[: parameters["limit"]]

    def execute_write(self, query, **parameters):
        self.writes.append(parameters)


class EmbedPendingTests(unittest.TestCase):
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
        dashboard.assert_called_once_with()

    def test_a_silent_service_stops_the_pass_for_a_retry(self):
        database = FakeDatabase(3)
        model = FakeModel([[0.5, 0.25]], None, None)
        result, dashboard = self.run_pass(model, database)
        self.assertEqual((result.done, result.has_more, result.is_failed), (1, False, True))
        self.assertEqual(model.calls, 3)
        dashboard.assert_called_once_with()  # the one stored vector still counts

    def test_a_refused_listing_is_skipped_while_the_service_answers_the_others(self):
        database = FakeDatabase(3)
        result, _ = self.run_pass(FakeModel(None, [[0.5, 0.25]], [[1.0, 0.0]]), database)
        self.assertEqual((result.done, result.is_failed, result.details), (2, False, {"skipped": 1}))
        self.assertEqual([write["id"] for write in database.writes], [9000000001, 9000000002])

    def test_nothing_to_embed_is_a_quiet_pass(self):
        result, dashboard = self.run_pass(FakeModel(), FakeDatabase(0))
        self.assertEqual((result.done, result.has_more, result.is_failed), (0, False, False))
        dashboard.assert_not_called()


if __name__ == "__main__":
    unittest.main()
