"""create cards.translations and cards.fos_type when missing

Revision ID: e1f2a3b4c5d6
Revises: a0d08e448323
Create Date: 2026-12-13

The Card model has two columns that no earlier migration creates: `translations` and
`fos_type` (they were added to the original database outside Alembic). The next migration
(4b83b9e93a2a) alters `fos_type` and a6dcf482f0a2 alters `translations`, so on an empty
database `alembic upgrade head` failed. This revision creates both columns with the types
those migrations expect.

Inserted into the existing chain (4b83b9e93a2a now revises this one). It is idempotent:
- a database already at a later revision never runs it (Alembic only tracks the head);
- a database where the columns were added by hand is left unchanged (IF NOT EXISTS).
"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'e1f2a3b4c5d6'
down_revision: Union[str, None] = 'a0d08e448323'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE cards ADD COLUMN IF NOT EXISTS translations JSONB")
    # TEXT: 4b83b9e93a2a then converts it to VARCHAR(64) and indexes it
    op.execute("ALTER TABLE cards ADD COLUMN IF NOT EXISTS fos_type TEXT")


def downgrade() -> None:
    op.execute("ALTER TABLE cards DROP COLUMN IF EXISTS fos_type")
    op.execute("ALTER TABLE cards DROP COLUMN IF EXISTS translations")
