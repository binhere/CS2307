"""Give every listing its search vector, one listing after another, in the background.

Posting a listing asks this step for a pass. A pass embeds listings that have no vector yet, oldest
first, one request at a time. Embedding each posted listing in its own background task, as before,
sent hundreds of requests at once during a zip upload; the embedding service could not keep up, most
requests timed out, and those listings were never embedded. One request at a time keeps the service
answering search queries too, and a pass started at startup embeds whatever is still missing.

When the embedding service does not answer, the pass stops and the step retries with a growing delay
(background_step.RETRY_DELAYS_SECONDS). A listing the service refuses while it answers others is
skipped in that pass and tried again in the next one.
"""

from __future__ import annotations

from typing import List

from src.search.embedding import embedding_model
from src.services.background_step import BackgroundStep, PassResult
from src.services.monitoring.dashboard_refresh import dashboard_refresher
from src.settings.event import postgres_client

BATCH_SIZE = 20
ADVISORY_LOCK_KEY = 2307_0013
# Two failures in a row mean the service is down rather than one listing being refused.
CONSECUTIVE_FAILURES_FOR_OUTAGE = 2

SELECT_WITHOUT_VECTOR = """
SELECT id, search_text FROM properties
WHERE embedding IS NULL AND is_active = true AND is_deleted = false AND COALESCE(search_text, '') <> ''
ORDER BY id
LIMIT :limit
"""
STORE_VECTOR = "UPDATE properties SET embedding = CAST(:embedding AS vector), embedding_model = :model WHERE id = :id"


def vector_literal(values: List[float]) -> str:
    """Write a vector as pgvector's text input, e.g. "[0.50000000,0.25000000]".

    Args:
        values: The vector's components.

    Returns:
        str: The literal, eight decimals per component.
    """
    return "[" + ",".join(f"{float(value):.8f}" for value in values) + "]"


def embed_pending(is_startup: bool, batch_size: int = BATCH_SIZE) -> PassResult:
    """Embed a batch of listings without a vector (one pass of the step).

    Args:
        is_startup: Unused: the startup pass does the same work.
        batch_size: Most listings to embed in this pass.

    Returns:
        PassResult: done counts stored vectors; is_failed when the service stopped answering;
        details counts listings it refused while answering others.
    """
    rows = postgres_client.fetch_mappings(SELECT_WITHOUT_VECTOR, limit=batch_size)
    stored = skipped = consecutive_failures = 0
    is_outage = False
    for row in rows:
        vectors = embedding_model.encode([row["search_text"]], kind="passage")
        if vectors is None:
            skipped += 1
            consecutive_failures += 1
            if consecutive_failures >= CONSECUTIVE_FAILURES_FOR_OUTAGE:
                is_outage = True
                break
            continue
        consecutive_failures = 0
        postgres_client.execute_write(STORE_VECTOR, embedding=vector_literal(vectors[0]), model=embedding_model.model_name,
                                      id=row["id"])
        stored += 1
    if stored:
        # The dashboard counts listings with a vector.
        dashboard_refresher.request()
    return PassResult(
        done=stored,
        has_more=len(rows) == batch_size and stored > 0 and not is_outage,
        is_failed=is_outage or (skipped > 0 and stored == 0),
        details={"skipped": skipped} if skipped else {},
    )


embedding_step = BackgroundStep("embedding", ADVISORY_LOCK_KEY, embed_pending)
