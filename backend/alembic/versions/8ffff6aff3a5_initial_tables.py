"""initial_tables

Revision ID: 8ffff6aff3a5
Revises: 
Create Date: 2026-07-27 14:11:22.862773

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = '8ffff6aff3a5'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'cards',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            'phase',
            sa.String(length=64),
            nullable=False,
            comment='The C2PCT phase this card belongs to.',
        ),
        sa.Column(
            'question_text',
            sa.Text(),
            nullable=False,
            comment='The prompt/question displayed to the user on the card.',
        ),
        sa.Column(
            'order_in_phase',
            sa.Integer(),
            nullable=False,
            comment='Display order within the phase (0-indexed).',
        ),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_cards_phase'), 'cards', ['phase'], unique=False)

    op.create_table(
        'sessions',
        sa.Column(
            'id',
            postgresql.UUID(as_uuid=True),
            nullable=False,
            comment='Anonymous session identifier — never tied to a user account.',
        ),
        sa.Column(
            'created_at',
            sa.DateTime(timezone=True),
            nullable=False,
            comment='UTC timestamp when the session was initialized.',
        ),
        sa.Column(
            'completed_at',
            sa.DateTime(timezone=True),
            nullable=True,
            comment='UTC timestamp when the session was completed.',
        ),
        sa.Column(
            'card_sequence',
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
            comment=(
                'JSONB array of card interactions. '
                'Populated by POST /api/sessions/{session_id}/complete.'
            ),
        ),
        sa.PrimaryKeyConstraint('id'),
    )


def downgrade() -> None:
    op.drop_table('sessions')
    op.drop_index(op.f('ix_cards_phase'), table_name='cards')
    op.drop_table('cards')
