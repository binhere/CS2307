"""Parameterized SQL access for the ``users`` table.

Uses the ``postgres_client`` context-manager helpers (``fetch_mappings`` /
``fetch_write``), which raise on database errors.
"""

from __future__ import annotations

from typing import Optional

from src.settings.event import postgres_client


def get_by_username(username: str) -> Optional[dict]:
    rows = postgres_client.fetch_mappings(
        "SELECT id, username, password_hash, display_name, is_active, is_admin "
        "FROM users WHERE username = :username",
        username=username,
    )
    return rows[0] if rows else None


def get_by_id(user_id: int) -> Optional[dict]:
    rows = postgres_client.fetch_mappings(
        "SELECT id, username, password_hash, display_name, is_active, is_admin "
        "FROM users WHERE id = :user_id",
        user_id=user_id,
    )
    return rows[0] if rows else None


def create_user(username: str, password_hash: str, display_name: Optional[str]) -> dict:
    rows = postgres_client.fetch_write(
        "INSERT INTO users (username, password_hash, display_name) "
        "VALUES (:username, :password_hash, :display_name) "
        "RETURNING id, username, display_name",
        username=username,
        password_hash=password_hash,
        display_name=display_name,
    )
    return rows[0]


def restore_account(user_id: int, password_hash: str) -> None:
    """Give an account a new password hash and make it active again (used for the demo account).

    Args:
        user_id: The account's id.
        password_hash: bcrypt hash of the password the account must accept.
    """
    postgres_client.execute_write(
        "UPDATE users SET password_hash = :password_hash, is_active = true WHERE id = :user_id",
        password_hash=password_hash,
        user_id=user_id,
    )
