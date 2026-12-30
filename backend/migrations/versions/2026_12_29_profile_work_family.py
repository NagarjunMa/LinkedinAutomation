"""Record the user's type of work on the profile."""

import sqlalchemy as sa
from alembic import op

revision = "2026_12_29_profile_work_family"
down_revision = "2026_12_25_profile_career_target"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Free text at the database level: the allowed values live in app.schemas.profile.WorkFamily.
    op.add_column("user_profiles", sa.Column("work_family", sa.String(32), nullable=True))


def downgrade() -> None:
    op.drop_column("user_profiles", "work_family")
