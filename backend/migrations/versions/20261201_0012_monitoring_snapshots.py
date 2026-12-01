"""Store the data dashboard's numbers instead of computing them on a visit.

monitoring_snapshots holds the last computed "Dữ liệu và mô hình" snapshot. The backend builds it
on the first deploy and again after listings are posted, embedded or geocoded and after a training
run deploys a model (src/services/monitoring/dashboard_refresh.py), so the API only reads this row.

Revision ID: 20261201_0012
Revises: 20261128_0011
Create Date: 2026-12-01
"""

from typing import Sequence, Union

from alembic import op


revision: str = "20261201_0012"
down_revision: Union[str, None] = "20261128_0011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS monitoring_snapshots (
            name VARCHAR(64) PRIMARY KEY,
            snapshot JSONB NOT NULL,
            built_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS monitoring_snapshots")
