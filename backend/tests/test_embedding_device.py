import os
import unittest
from unittest.mock import Mock, patch

try:
    import numpy as np
except ImportError:  # Parser-only environments may not install numeric dependencies.
    np = None


@unittest.skipUnless(np is not None, "numpy is not installed in this test environment")
class EmbeddingApiTests(unittest.TestCase):
    @patch("src.search.embedding.http_session.post")
    def test_lmstudio_calls_embeddings_api_and_normalizes_vectors(self, post):
        from src.search.embedding import EmbeddingModel

        first = [0.0] * 1024
        first[0] = 3.0
        first[1] = 4.0
        second = [0.0] * 1024
        second[2] = 2.0
        response = Mock()
        response.json.return_value = {
            "data": [
                {"index": 1, "embedding": second},
                {"index": 0, "embedding": first},
            ]
        }
        post.return_value = response
        with patch.dict(
            os.environ,
            {
                "SEARCH_EMBEDDING_PROVIDER": "lmstudio",
                "SEARCH_EMBEDDING_MODEL": "test-e5",
                "SEARCH_EMBEDDING_BASE_URL": "http://localhost:1234/v1",
                "SEARCH_EMBEDDING_API_KEY": "secret",
            },
            clear=True,
        ):
            model = EmbeddingModel()
            vectors = model.encode(["căn hộ", "nhà phố"], kind="passage")

        self.assertEqual(vectors.shape, (2, 1024))
        np.testing.assert_allclose(np.linalg.norm(vectors, axis=1), [1.0, 1.0])
        post.assert_called_once_with(
            "http://localhost:1234/v1/embeddings",
            headers={"Content-Type": "application/json", "Authorization": "Bearer secret"},
            json={"model": "test-e5", "input": ["căn hộ", "nhà phố"]},
            timeout=300.0,
        )

    @patch("src.search.embedding.http_session.post")
    def test_lmstudio_rejects_vectors_with_wrong_dimension(self, post):
        from src.search.embedding import EmbeddingModel

        response = Mock()
        response.json.return_value = {"data": [{"index": 0, "embedding": [1.0, 2.0]}]}
        post.return_value = response
        with patch.dict(os.environ, {"SEARCH_EMBEDDING_PROVIDER": "lmstudio"}, clear=True):
            model = EmbeddingModel()
            self.assertIsNone(model.encode_query("test"))

    @patch("src.search.embedding.http_session.post")
    def test_lmstudio_can_request_schema_dimension(self, post):
        from src.search.embedding import EmbeddingModel

        response = Mock()
        response.json.return_value = {"data": [{"index": 0, "embedding": [1.0] * 1024}]}
        post.return_value = response
        with patch.dict(
            os.environ,
            {
                "SEARCH_EMBEDDING_PROVIDER": "lmstudio",
                "SEARCH_EMBEDDING_REQUEST_DIMENSIONS": "1024",
            },
            clear=True,
        ):
            model = EmbeddingModel()
            vectors = model.encode_query("test")

        self.assertEqual(vectors.shape, (1024,))
        self.assertEqual(post.call_args.kwargs["json"]["dimensions"], 1024)

    @patch("src.search.embedding.http_session.post")
    def test_query_request_timeout_never_exceeds_stage_budget(self, post):
        from src.search.embedding import EmbeddingModel

        response = Mock()
        response.json.return_value = {"data": [{"index": 0, "embedding": [1.0] * 1024}]}
        post.return_value = response
        with patch.dict(
            os.environ,
            {"SEARCH_EMBEDDING_TIMEOUT": "60", "SEARCH_EMBEDDING_STAGE_TIMEOUT_SECONDS": "7"},
            clear=True,
        ):
            model = EmbeddingModel()
            model.encode_query("căn hộ quận 7")
            query_timeout = post.call_args.kwargs["timeout"]
            model.encode(["căn hộ"], kind="passage")
            passage_timeout = post.call_args.kwargs["timeout"]

        self.assertEqual(query_timeout, 7.0)
        self.assertEqual(passage_timeout, 60.0)

    @patch("src.search.embedding.http_session.post")
    def test_a_listing_gets_five_minutes_by_default_and_a_query_twenty_seconds(self, post):
        # 60 s cut off every listing longer than ~1,000 characters on half a core of the server's CPU.
        from src.search.embedding import EmbeddingModel

        response = Mock()
        response.json.return_value = {"data": [{"index": 0, "embedding": [1.0] * 1024}]}
        post.return_value = response
        with patch.dict(os.environ, {}, clear=True):
            model = EmbeddingModel()
            model.encode(["căn hộ"], kind="passage")
            passage_timeout = post.call_args.kwargs["timeout"]
            model.encode(["căn hộ"], kind="query")
            query_timeout = post.call_args.kwargs["timeout"]

        self.assertEqual((passage_timeout, query_timeout), (300.0, 20.0))


if __name__ == "__main__":
    unittest.main()
