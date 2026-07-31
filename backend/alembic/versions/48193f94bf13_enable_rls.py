"""enable_rls

Revision ID: 48193f94bf13
Revises: a81e886d8384
Create Date: 2026-07-31 14:49:01.098012

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '48193f94bf13'
down_revision: Union[str, None] = 'a81e886d8384'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    tables = ['users', 'workshops', 'sessions', 'session_participants', 'cards', 'alembic_version']
    for table in tables:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")


def downgrade() -> None:
    tables = ['users', 'workshops', 'sessions', 'session_participants', 'cards', 'alembic_version']
    for table in tables:
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")
