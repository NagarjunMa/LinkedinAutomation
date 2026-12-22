"""Add the profile target market and job description."""

import sqlalchemy as sa
from alembic import op

revision = "2026_12_19_profile_target"
down_revision = "2026_12_13_drop_unused_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("user_profiles", sa.Column("target_market", sa.String(8), nullable=True))
    op.add_column("user_profiles", sa.Column("target_job_description", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("user_profiles", "target_job_description")
    op.drop_column("user_profiles", "target_market")
