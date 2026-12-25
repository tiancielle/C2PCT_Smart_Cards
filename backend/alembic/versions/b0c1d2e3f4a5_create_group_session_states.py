"""create group_session_states (live group-session state, replaces Redis/memory)

Revision ID: b0c1d2e3f4a5
Revises: a9b8c7d6e5f4
Create Date: 2026-12-13

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'b0c1d2e3f4a5'
down_revision: Union[str, None] = 'a9b8c7d6e5f4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'group_session_states',
        sa.Column('session_id', postgresql.UUID(as_uuid=True),
                  sa.ForeignKey('sessions.id', ondelete='CASCADE'), primary_key=True,
                  comment='The group session this live state belongs to.'),
        sa.Column('state', postgresql.JSONB(), nullable=False,
                  comment='Server-held session state (see app/core/group_state.new_state).'),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False,
                  comment='Last change; states idle for more than 24 h are dropped at startup.'),
    )


def downgrade() -> None:
    op.drop_table('group_session_states')
