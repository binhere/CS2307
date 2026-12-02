"""Mark the accounts that may use operator endpoints.

The listing vector transfer (/v1/embeddings) writes search vectors straight into properties, so it
must not be open to every signed-in account: the shared demo account's password is public.
users.is_admin is false for every account; an operator grants it with SQL.

Revision ID: 20261202_0014
Revises: 20261201_0013
Create Date: 2026-12-02
"""

from typing import Sequence, Union

from alembic import op


revision: str = "20261202_0014"
down_revision: Union[str, None] = "20261201_0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false")


def downgrade() -> None:
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS is_admin")
