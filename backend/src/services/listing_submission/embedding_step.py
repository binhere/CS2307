"""Give every listing its search vector, one listing after another, in the background.

Posting a listing asks this step for a pass. A pass embeds listings that have no vector yet, oldest
first, one request at a time. Embedding each posted listing in its own background task, as before,
sent hundreds of requests at once during a zip upload; the embedding service could not keep up, most
requests timed out, and those listings were never embedded. One request at a time keeps the service
answering search queries too, and a pass started at startup embeds whatever is still missing.

A listing that fails is put aside, so it can never hold up the listings behind it: it is tried again
after SET_ASIDE_SECONDS, doubling with each failure up to SET_ASIDE_LIMIT_SECONDS, and at the next
startup. After a failure the step embeds a short probe text: when the service answers it, the pass
goes on with the next listing; when it does not, the service is down and the step retries with a
growing delay (background_step.RETRY_DELAYS_SECONDS).
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Dict, List

from src.search.embedding import embedding_model
from src.services.background_step import BackgroundStep, PassResult
from src.services.monitoring.dashboard_refresh import dashboard_refresher
from src.settings.event import postgres_client

BATCH_SIZE = 20
ADVISORY_LOCK_KEY = 2307_0013
SET_ASIDE_SECONDS = 3600.0
SET_ASIDE_LIMIT_SECONDS = 86400.0
# Short enough to answer within the query timeout even on a slow CPU share.
PROBE_TEXT = "căn hộ"

SELECT_WITHOUT_VECTOR = """
SELECT id, search_text FROM properties
WHERE embedding IS NULL AND is_active = true AND is_deleted = false AND COALESCE(search_text, '') <> ''
  AND NOT (id = ANY(CAST(:set_aside_ids AS bigint[])))
ORDER BY id
LIMIT :limit
"""
STORE_VECTOR = "UPDATE properties SET embedding = CAST(:embedding AS vector), embedding_model = :model WHERE id = :id"


@dataclass
class SetAsideListing:
    """A listing that failed: when to try it again and how many times it failed."""

    retry_at: float
    failure_count: int


# In memory only: a restart tries every listing again, which is what the startup pass is for.
set_aside_listings: Dict[int, SetAsideListing] = {}


def vector_literal(values: List[float]) -> str:
    """Write a vector as pgvector's text input, e.g. "[0.50000000,0.25000000]".

    Args:
        values: The vector's components.

    Returns:
        str: The literal, eight decimals per component.
    """
    return "[" + ",".join(f"{float(value):.8f}" for value in values) + "]"


def set_aside(listing_id: int, now: float) -> None:
    """Keep a failed listing out of the next passes for a delay that doubles with each failure.

    Args:
        listing_id: The listing's properties.id.
        now: time.monotonic() at the failure.
    """
    previous = set_aside_listings.get(listing_id)
    failure_count = previous.failure_count + 1 if previous else 1
    delay = min(SET_ASIDE_SECONDS * 2 ** (failure_count - 1), SET_ASIDE_LIMIT_SECONDS)
    set_aside_listings[listing_id] = SetAsideListing(retry_at=now + delay, failure_count=failure_count)


def is_service_answering() -> bool:
    """Embed a short probe text, uncached, to tell a down service from one listing that failed.

    Returns:
        bool: True when the embedding service returned a vector within the query timeout.
    """
    return embedding_model.encode([PROBE_TEXT], kind="query") is not None


def embed_pending(is_startup: bool, batch_size: int = BATCH_SIZE) -> PassResult:
    """Embed a batch of listings without a vector (one pass of the step).

    Args:
        is_startup: Unused: the startup pass does the same work.
        batch_size: Most listings to embed in this pass.

    Returns:
        PassResult: done counts stored vectors; is_failed when the service stopped answering;
        details counts listings put aside; retry_after_seconds is when the first put-aside
        listing is due again.
    """
    now = time.monotonic()
    waiting_ids = [listing_id for listing_id, entry in set_aside_listings.items() if entry.retry_at > now]
    rows = postgres_client.fetch_mappings(SELECT_WITHOUT_VECTOR, limit=batch_size, set_aside_ids=waiting_ids)
    stored = put_aside = 0
    is_outage = False
    for row in rows:
        vectors = embedding_model.encode([row["search_text"]], kind="passage")
        if vectors is None:
            # Put aside even when the service is down, so the next pass starts further along.
            set_aside(row["id"], time.monotonic())
            put_aside += 1
            if not is_service_answering():
                is_outage = True
                break
            continue
        postgres_client.execute_write(STORE_VECTOR, embedding=vector_literal(vectors[0]), model=embedding_model.model_name,
                                      id=row["id"])
        set_aside_listings.pop(row["id"], None)
        stored += 1
    if stored:
        # The dashboard counts listings with a vector.
        dashboard_refresher.request()
    now = time.monotonic()
    retry_times = [entry.retry_at for entry in set_aside_listings.values() if entry.retry_at > now]
    return PassResult(
        done=stored,
        has_more=len(rows) == batch_size and not is_outage,
        is_failed=is_outage,
        details={"set_aside": put_aside} if put_aside else {},
        retry_after_seconds=min(retry_times) - now if retry_times else None,
    )


embedding_step = BackgroundStep("embedding", ADVISORY_LOCK_KEY, embed_pending)
