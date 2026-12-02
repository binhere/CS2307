"""Listing vector transfer: the checks an uploaded vector must pass, what gets stored, and who may call it."""

import asyncio
import math
import unittest
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

from sqlalchemy.exc import OperationalError

from src.services.listing_submission import embedding_transfer
from src.services.listing_submission.embedding_transfer import (
    InvalidVectorError, ModelMismatchError, store_uploaded_vectors, unit_vector,
)

SERVER_MODEL = embedding_transfer.embedding_model.model_name
DIMENSION = embedding_transfer.embedding_model.dimension


def vector(first=3.0, second=4.0):
    """A full-size vector whose length is 5 with the defaults."""
    return [first, second] + [0.0] * (DIMENSION - 2)


def upload(listing_id, embedding=None):
    """One uploaded item with a plausible MD5."""
    return {"id": listing_id, "text_hash": "0" * 32, "embedding": embedding or vector()}


class UnitVectorTests(unittest.TestCase):
    def test_a_vector_is_scaled_to_unit_length(self):
        scaled = unit_vector(vector())
        self.assertEqual(scaled[:2], [0.6, 0.8])
        self.assertAlmostEqual(math.sqrt(sum(value * value for value in scaled)), 1.0)

    def test_wrong_size_non_finite_and_zero_vectors_are_refused(self):
        for bad in ([1.0] * 3, vector(float("nan")), vector(float("inf")), vector(0.0, 0.0)):
            with self.assertRaises(InvalidVectorError):
                unit_vector(bad)


class StoreTests(unittest.TestCase):
    @contextmanager
    def database(self, stored_ids):
        """Stand in for the transaction; an UPDATE returns the id only for listings in stored_ids."""
        connection = MagicMock()

        def execute(query, row):
            result = MagicMock()
            result.scalar.return_value = row["id"] if row["id"] in stored_ids else None
            return result

        connection.execute.side_effect = execute
        transaction = MagicMock()
        transaction.__enter__.return_value = connection
        engine = MagicMock(begin=MagicMock(return_value=transaction))
        with patch.object(embedding_transfer.postgres_client, "engine", engine), \
                patch.object(embedding_transfer.dashboard_refresher, "request") as dashboard:
            yield connection, dashboard

    def test_only_listings_still_without_a_vector_and_with_the_same_text_are_stored(self):
        with self.database(stored_ids={1, 3}) as (connection, dashboard):
            result = store_uploaded_vectors(SERVER_MODEL, [upload(1), upload(2), upload(3)])
        self.assertEqual(result, {"stored": 2, "skipped_ids": [2]})
        statement = str(connection.execute.call_args_list[0].args[0])
        self.assertIn("embedding IS NULL", statement)
        self.assertIn("md5(search_text) = :text_hash", statement)
        first_row = connection.execute.call_args_list[0].args[1]
        self.assertTrue(first_row["embedding"].startswith("[0.60000000,0.80000000,"))
        self.assertEqual(first_row["model"], SERVER_MODEL)
        dashboard.assert_called_once_with()

    def test_nothing_stored_leaves_the_dashboard_alone(self):
        with self.database(stored_ids=set()) as (_, dashboard):
            result = store_uploaded_vectors(SERVER_MODEL, [upload(1)])
        self.assertEqual(result, {"stored": 0, "skipped_ids": [1]})
        dashboard.assert_not_called()

    def test_another_model_or_a_bad_vector_stores_nothing(self):
        with self.database(stored_ids={1, 2}) as (connection, _):
            with self.assertRaises(ModelMismatchError):
                store_uploaded_vectors("another-model:1b", [upload(1)])
            with self.assertRaises(InvalidVectorError):
                store_uploaded_vectors(SERVER_MODEL, [upload(1), upload(2, [1.0] * 3)])
        connection.execute.assert_not_called()


class ListingTests(unittest.TestCase):
    def test_a_full_page_points_to_the_next_one_and_a_short_page_ends(self):
        rows = [{"id": 10, "search_text": "a", "text_hash": "x"}, {"id": 12, "search_text": "b", "text_hash": "y"}]
        with patch.object(embedding_transfer.postgres_client, "fetch_mappings", side_effect=[rows, [{"remaining": 40}]]):
            full = embedding_transfer.list_pending(0, 2)
        with patch.object(embedding_transfer.postgres_client, "fetch_mappings", side_effect=[rows, [{"remaining": 2}]]):
            short = embedding_transfer.list_pending(0, 3)
        self.assertEqual((full["next_after_id"], full["remaining"], full["model"]), (12, 40, SERVER_MODEL))
        self.assertIsNone(short["next_after_id"])

    def test_reference_vectors_come_back_as_numbers(self):
        row = {"id": 5, "search_text": "Căn hộ", "embedding": "[0.6,0.8]"}
        with patch.object(embedding_transfer.postgres_client, "fetch_mappings", return_value=[row]) as fetch:
            reference = embedding_transfer.list_reference(5)
        self.assertEqual(reference["listings"][0]["embedding"], [0.6, 0.8])
        self.assertEqual(fetch.call_args.kwargs["model"], SERVER_MODEL)


class ApiTests(unittest.TestCase):
    def call(self, method, path, user, **request):
        """Call the app with get_current_user answering user (None: no token)."""
        import httpx
        from src.main import app
        from src.services.auth.dependencies import get_current_user

        async def send():
            if user is not None:
                app.dependency_overrides[get_current_user] = lambda: user
            try:
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                    return await client.request(method, path, **request)
            finally:
                app.dependency_overrides.pop(get_current_user, None)

        return asyncio.run(send())

    def test_only_administrators_may_read_or_write_vectors(self):
        page = {"listings": [], "next_after_id": None, "remaining": 0}
        with patch.object(embedding_transfer, "list_pending", return_value=page):
            anonymous = self.call("GET", "/v1/embeddings/pending", None)
            member = self.call("GET", "/v1/embeddings/pending", {"id": 7, "username": "demo", "is_admin": False})
            admin = self.call("GET", "/v1/embeddings/pending", {"id": 1, "username": "owner", "is_admin": True})
        self.assertEqual((anonymous.status_code, member.status_code, admin.status_code), (401, 403, 200))
        self.assertEqual(admin.json()["data"]["remaining"], 0)

    def test_upload_errors_are_answered_in_the_envelope(self):
        admin = {"id": 1, "username": "owner", "is_admin": True}
        body = {"model": SERVER_MODEL, "vectors": [upload(1)]}
        with patch.object(embedding_transfer, "store_uploaded_vectors", side_effect=ModelMismatchError("other model")):
            mismatch = self.call("PUT", "/v1/embeddings", admin, json=body)
        with patch.object(embedding_transfer, "store_uploaded_vectors", side_effect=InvalidVectorError("too short")):
            invalid = self.call("PUT", "/v1/embeddings", admin, json=body)
        failure = OperationalError("UPDATE", {}, Exception("connection to db.internal:5432 refused"))
        with patch.object(embedding_transfer, "store_uploaded_vectors", side_effect=failure):
            down = self.call("PUT", "/v1/embeddings", admin, json=body)
        too_many = self.call("PUT", "/v1/embeddings", admin,
                             json={"model": SERVER_MODEL, "vectors": [upload(1)] * (embedding_transfer.UPLOAD_LIMIT + 1)})
        self.assertEqual((mismatch.status_code, mismatch.json()["errors"][0]["msg"]), (409, "MODEL_MISMATCH"))
        self.assertEqual((invalid.status_code, invalid.json()["errors"][0]["msg"]), (400, "INVALID_VECTOR"))
        self.assertEqual(down.status_code, 503)
        self.assertNotIn("db.internal", down.text)
        self.assertEqual(too_many.status_code, 400)


if __name__ == "__main__":
    unittest.main()
