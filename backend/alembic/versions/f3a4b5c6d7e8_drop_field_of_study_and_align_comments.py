"""drop users.field_of_study and align column comments with the models

- users.field_of_study was added by 4b83b9e93a2a but the User model no longer
  has it and no code reads or writes it. DROP ... IF EXISTS keeps the
  migration safe on databases where it was already removed by hand.
- teacher_students and users.role comments were declared in the models but
  never written by a migration.
After this revision `alembic check` reports no difference with the models.

Revision ID: f3a4b5c6d7e8
Revises: c7d8e9f0a1b2
Create Date: 2026-12-13

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f3a4b5c6d7e8'
down_revision: Union[str, None] = 'c7d8e9f0a1b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (table, column, existing type, comment after upgrade, comment before upgrade)
COMMENTS = [
    ("teacher_students", "teacher_id", sa.UUID(), "The teacher user.", None),
    ("teacher_students", "student_id", sa.UUID(), "The student user.", None),
    ("teacher_students", "linked_at", sa.DateTime(timezone=True),
     "When the teacher\u2013student link was created.", None),
    ("teacher_students", "status", sa.String(16),
     "'pending' until the student accepts the teacher's invite, then 'accepted'.", None),
    ("users", "role", sa.String(32),
     "Access role: 'participant', 'teacher', or 'admin'.",
     "Access role: 'participant' or 'admin'."),
]


def upgrade() -> None:
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS field_of_study")
    for table, column, type_, new, old in COMMENTS:
        op.alter_column(table, column, existing_type=type_, comment=new, existing_comment=old)


def downgrade() -> None:
    for table, column, type_, new, old in COMMENTS:
        op.alter_column(table, column, existing_type=type_, comment=old, existing_comment=new)
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS field_of_study VARCHAR(128)")
    op.execute(
        "COMMENT ON COLUMN users.field_of_study IS "
        "'Specific field of study for the user profile.'"
    )
