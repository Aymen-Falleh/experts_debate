"""the spoken scenes, the decision and the first test to run

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade() -> None:
    op.add_column("debates", sa.Column("decision", sa.String(length=16), nullable=True))
    op.add_column("debates", sa.Column("first_test", sa.Text(), nullable=True))
    op.add_column("debates", sa.Column("scenes", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("debates", "scenes")
    op.drop_column("debates", "first_test")
    op.drop_column("debates", "decision")
