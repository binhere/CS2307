"""Parameterized SQL for feedback capture (interactions + impressions)."""

from __future__ import annotations

from typing import List, Optional

from src.settings.event import postgres_client


def insert_interaction(
    user_id: Optional[int],
    session_id: Optional[str],
    listing_id: Optional[int],
    action_type: str,
    source: Optional[str],
    dwell_time_seconds: Optional[float],
    implicit_score: float,
    raw_query: Optional[str],
    conversation_id: Optional[int],
) -> dict:
    rows = postgres_client.fetch_write(
        "INSERT INTO interactions "
        "(user_id, session_id, listing_id, action_type, source, dwell_time_seconds, "
        " implicit_score, raw_query, conversation_id) "
        "VALUES (:user_id, :session_id, :listing_id, :action_type, :source, "
        " :dwell_time_seconds, :implicit_score, :interaction_raw_query, :conversation_id) "
        "RETURNING id, created_at",
        user_id=user_id,
        session_id=session_id,
        listing_id=listing_id,
        action_type=action_type,
        source=source,
        dwell_time_seconds=dwell_time_seconds,
        implicit_score=implicit_score,
        interaction_raw_query=raw_query,
        conversation_id=conversation_id,
    )
    return rows[0]


def insert_recommendation_events(rows: List[dict]) -> int:
    """Bulk-insert one impression row per shown listing. Best-effort."""
    return postgres_client.execute_write_many(
        "INSERT INTO recommendation_events "
        "(result_set_id, user_id, session_id, conversation_id, raw_query, "
        " algorithm_version, listing_id, retrieval_rank, score, llm_chosen, llm_rank) "
        "VALUES (:result_set_id, :user_id, :session_id, :conversation_id, :raw_query, "
        " :algorithm_version, :listing_id, :retrieval_rank, :score, :llm_chosen, :llm_rank)",
        rows,
    )


def get_saved_listing_ids(user_id: int) -> List[int]:
    """Listings currently saved by the user (latest save/unsave per listing is a save).

    Backs the heart button's initial filled state so a saved listing renders as
    saved on load and re-saves don't pile up duplicate rows, and the "Tin đã lưu" page.

    Args:
        user_id: The signed-in user.

    Returns:
        list: Listing ids, the most recently saved first.
    """
    rows = postgres_client.fetch_mappings(
        "SELECT listing_id FROM ("
        "  SELECT DISTINCT ON (listing_id) listing_id, action_type, created_at, id"
        "  FROM interactions"
        "  WHERE user_id = :user_id AND listing_id IS NOT NULL"
        "        AND action_type IN ('save', 'unsave')"
        "  ORDER BY listing_id, created_at DESC, id DESC"
        ") latest WHERE action_type = 'save'"
        " ORDER BY created_at DESC, id DESC",
        user_id=user_id,
    )
    return [int(row["listing_id"]) for row in rows if row.get("listing_id") is not None]


def get_recent_interactions(user_id: int, limit: int = 200) -> List[dict]:
    """Recent interactions used to build a user's preference profile.

    Args:
        user_id: The user whose interactions are read.
        limit: Maximum number of rows.

    Returns:
        List[dict]: Newest first, each {listing_id, action_type, implicit_score,
        district, property_type, price_range}. Positive signals plus ``unsave``
        rows: an unsave scores 0 but must still cancel an earlier save.
    """
    return postgres_client.fetch_mappings(
        "SELECT i.listing_id, i.action_type, i.implicit_score, "
        "       p.district, p.property_type, p.price_range "
        "FROM interactions i "
        "LEFT JOIN properties p ON p.listing_id = i.listing_id "
        "WHERE i.user_id = :user_id "
        "  AND (i.implicit_score > 0 OR i.action_type = 'unsave') "
        "ORDER BY i.created_at DESC, i.id DESC LIMIT :limit",
        user_id=user_id,
        limit=limit,
    )
