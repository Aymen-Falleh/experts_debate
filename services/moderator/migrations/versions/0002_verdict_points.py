"""verdict points (pros and cons) and the model that wrote the verdict

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade() -> None:
    op.add_column("debates", sa.Column("verdict_points", sa.JSON(), nullable=True))
    op.add_column("debates", sa.Column("verdict_model", sa.String(length=64), nullable=True))


def downgrade() -> None:
    op.drop_column("debates", "verdict_model")
    op.drop_column("debates", "verdict_points")
