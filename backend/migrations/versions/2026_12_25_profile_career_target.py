"""Point the profile at the career target it carries."""

import sqlalchemy as sa
from alembic import op

revision = "2026_12_25_profile_career_target"
down_revision = "2026_12_19_profile_target"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # No foreign key: career_targets is keyed by (user_id, id) and a stale pointer is read as "no target".
    op.add_column("user_profiles", sa.Column("career_target_id", sa.String(36), nullable=True))


def downgrade() -> None:
    op.drop_column("user_profiles", "career_target_id")
