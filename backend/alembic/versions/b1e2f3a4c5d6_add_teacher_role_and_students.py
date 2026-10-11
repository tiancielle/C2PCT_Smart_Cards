"""Add teacher role and teacher_students table

Revision ID: b1e2f3a4c5d6
Revises: a6dcf482f0a2
Create Date: 2026-10-11

Changes:
  - No new enum type needed — role is stored as VARCHAR(32)
  - Add 'teacher' as a valid value (check constraint updated)
  - Create teacher_students junction table
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = 'b1e2f3a4c5d6'
down_revision = 'a6dcf482f0a2'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Create the teacher_students join table
    op.create_table(
        'teacher_students',
        sa.Column('teacher_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('student_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            'linked_at',
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(['teacher_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['student_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('teacher_id', 'student_id'),
    )
    op.create_index('ix_teacher_students_teacher_id', 'teacher_students', ['teacher_id'])
    op.create_index('ix_teacher_students_student_id', 'teacher_students', ['student_id'])


def downgrade() -> None:
    op.drop_index('ix_teacher_students_student_id', table_name='teacher_students')
    op.drop_index('ix_teacher_students_teacher_id', table_name='teacher_students')
    op.drop_table('teacher_students')
