"""Add status to teacher_students (pending invite → accepted link)

Revision ID: c7d8e9f0a1b2
Revises: b1e2f3a4c5d6
Create Date: 2026-10-14

Existing links default to 'accepted' so nothing changes for them.
"""

from alembic import op
import sqlalchemy as sa

revision = 'c7d8e9f0a1b2'
down_revision = 'b1e2f3a4c5d6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        'teacher_students',
        sa.Column('status', sa.String(16), nullable=False, server_default='accepted'),
    )


def downgrade() -> None:
    op.drop_column('teacher_students', 'status')
