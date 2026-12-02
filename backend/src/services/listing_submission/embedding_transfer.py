"""Move listing vectors between the server and an operator's faster machine.

The server's embedding service may run on a small CPU share: a typical listing then takes about a
minute, so a large backlog (a restored database, a big zip upload, a model change) takes days. An
administrator can instead download the listings that have no vector, embed them on a faster machine
with the same model and Ollama version (scripts/transfer_embeddings.py), and upload the vectors.

Uploaded vectors pass the checks the server's own embedding gets: the server's model name, 1024 finite
components, scaled to unit length; a vector is stored only while its listing still has no vector and
still has the text that was embedded (compared by MD5 of search_text). Reference listings let the
client compare its vectors with ones the server stored before uploading anything.
"""

from __future__ import annotations

import json
import math
from typing import Any, Dict, List, Optional, Sequence

from sqlalchemy import text

from src.search.embedding import embedding_model
from src.services.listing_submission.embedding_step import vector_literal
from src.services.monitoring.dashboard_refresh import dashboard_refresher
from src.settings.event import postgres_client

PENDING_PAGE_LIMIT = 500
REFERENCE_LIMIT = 20
UPLOAD_LIMIT = 500

PENDING_FILTER = """
FROM properties
WHERE embedding IS NULL AND is_active = true AND is_deleted = false AND COALESCE(search_text, '') <> ''
"""
SELECT_PENDING = f"""
SELECT id, search_text, md5(search_text) AS text_hash
{PENDING_FILTER} AND id > :after_id
ORDER BY id
LIMIT :limit
"""
COUNT_PENDING = f"SELECT COUNT(*) AS remaining {PENDING_FILTER}"
SELECT_REFERENCE = """
SELECT id, search_text, embedding::text AS embedding
FROM properties
WHERE embedding IS NOT NULL AND embedding_model = :model AND is_active = true AND is_deleted = false
ORDER BY id
LIMIT :limit
"""
STORE_UPLOADED = """
UPDATE properties SET embedding = CAST(:embedding AS vector), embedding_model = :model
WHERE id = :id AND embedding IS NULL AND is_active = true AND is_deleted = false
  AND md5(search_text) = :text_hash
RETURNING id
"""


class ModelMismatchError(ValueError):
    """The uploaded vectors were made with another model than the server's."""


class InvalidVectorError(ValueError):
    """An uploaded vector has the wrong size, a non-finite component or zero length."""


def transfer_settings() -> Dict[str, Any]:
    """How the client must embed so its vectors match the server's.

    Returns:
        dict: {"model": Ollama model tag, "passage_prefix": text put before each listing,
        "dimension": vector size}.
    """
    return {"model": embedding_model.model_name, "passage_prefix": embedding_model.passage_prefix,
            "dimension": embedding_model.dimension}


def list_pending(after_id: int, limit: int) -> Dict[str, Any]:
    """One page of listings without a vector, by ascending id.

    Args:
        after_id: Return listings with a larger id (0 for the first page).
        limit: Page size, at most PENDING_PAGE_LIMIT.

    Returns:
        dict: transfer_settings() plus "listings" [{id, search_text, text_hash}], "next_after_id"
        (the id to ask after for the next page, None on the last page) and "remaining" (all
        listings still without a vector).
    """
    limit = max(1, min(limit, PENDING_PAGE_LIMIT))
    listings = postgres_client.fetch_mappings(SELECT_PENDING, after_id=after_id, limit=limit)
    remaining = postgres_client.fetch_mappings(COUNT_PENDING)[0]["remaining"]
    return {**transfer_settings(), "listings": listings,
            "next_after_id": listings[-1]["id"] if len(listings) == limit else None, "remaining": int(remaining)}


def list_reference(limit: int) -> Dict[str, Any]:
    """Listings whose stored vector came from the server's model, with that vector.

    Args:
        limit: How many, at most REFERENCE_LIMIT; the lowest ids first.

    Returns:
        dict: transfer_settings() plus "listings" [{id, search_text, embedding: [float, ...]}].
    """
    rows = postgres_client.fetch_mappings(SELECT_REFERENCE, model=embedding_model.model_name,
                                          limit=max(1, min(limit, REFERENCE_LIMIT)))
    listings = [{**row, "embedding": json.loads(row["embedding"])} for row in rows]
    return {**transfer_settings(), "listings": listings}


def unit_vector(values: Sequence[float]) -> List[float]:
    """Check an uploaded vector and scale it to unit length, as the server does with its own.

    Args:
        values: The vector's components.

    Returns:
        list: The components divided by the vector's length.

    Raises:
        InvalidVectorError: Wrong size, a non-finite component, or zero length.
    """
    if len(values) != embedding_model.dimension:
        raise InvalidVectorError(f"expected {embedding_model.dimension} components, got {len(values)}")
    if not all(math.isfinite(value) for value in values):
        raise InvalidVectorError("a component is not a finite number")
    length = math.sqrt(sum(value * value for value in values))
    if length == 0:
        raise InvalidVectorError("the vector has zero length")
    return [value / length for value in values]


def store_uploaded_vectors(model: str, vectors: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Store uploaded vectors for listings that still need them, in one transaction.

    Args:
        model: The model the client embedded with; must be the server's.
        vectors: [{"id", "text_hash", "embedding"}], at most UPLOAD_LIMIT.

    Returns:
        dict: {"stored": count, "skipped_ids": ids not stored because the listing already has a
        vector, its text changed, or it is gone}.

    Raises:
        ModelMismatchError: model is not the server's embedding model.
        InvalidVectorError: A vector fails unit_vector(); nothing is stored.
    """
    if model != embedding_model.model_name:
        raise ModelMismatchError(f"the server embeds with {embedding_model.model_name}, not {model}")
    prepared = [{"id": item["id"], "text_hash": item["text_hash"], "model": model,
                 "embedding": vector_literal(unit_vector(item["embedding"]))} for item in vectors]
    stored_ids: List[int] = []
    with postgres_client.engine.begin() as connection:
        for row in prepared:
            stored: Optional[Any] = connection.execute(text(STORE_UPLOADED), row).scalar()
            if stored is not None:
                stored_ids.append(int(stored))
    if stored_ids:
        # The dashboard counts listings with a vector.
        dashboard_refresher.request()
    stored_set = set(stored_ids)
    return {"stored": len(stored_ids), "skipped_ids": [row["id"] for row in prepared if row["id"] not in stored_set]}
