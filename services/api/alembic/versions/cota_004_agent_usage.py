"""agent usage limits and conversation meta

Revision ID: cota_004
Revises: cota_003
Create Date: 2026-12-02
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "cota_004"
down_revision: str | None = "cota_003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "agent_usage",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("user.id"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("requests", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("tokens", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("minute", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("minute_requests", sa.Integer(), nullable=False, server_default="0"),
    )
    with op.batch_alter_table("agent_conversation") as batch:
        batch.add_column(sa.Column("meta", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("agent_conversation") as batch:
        batch.drop_column("meta")
    op.drop_table("agent_usage")
