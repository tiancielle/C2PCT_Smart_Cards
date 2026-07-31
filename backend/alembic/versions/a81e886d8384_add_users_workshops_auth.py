"""add_users_workshops_auth

Revision ID: a81e886d8384
Revises: 8ffff6aff3a5
Create Date: 2026-07-30 12:41:44.000768

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a81e886d8384'
down_revision: Union[str, None] = '8ffff6aff3a5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ── users ──────────────────────────────────────────────────────────────────
    op.create_table(
        'users',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('email', sa.String(length=320), nullable=False,
                  comment="User's email address (login identifier)."),
        sa.Column('hashed_password', sa.String(length=256), nullable=False,
                  comment="bcrypt hash of the user's password."),
        sa.Column('discipline', sa.String(length=128), nullable=True,
                  comment="Field of study/work (e.g. 'Computer Science', 'Psychology')."),
        sa.Column('niveau_etude', sa.String(length=64), nullable=True,
                  comment="Highest education level (e.g. 'Bachelor', 'Master', 'PhD')."),
        sa.Column('experience_ia', sa.String(length=64), nullable=True,
                  comment="Self-reported AI experience level."),
        sa.Column('experience_recherche', sa.String(length=64), nullable=True,
                  comment='Self-reported research experience level.'),
        sa.Column('pays', sa.String(length=64), nullable=True,
                  comment="ISO 3166-1 alpha-2 country code (e.g. 'FR', 'US', 'MA')."),
        sa.Column('langue', sa.String(length=8), nullable=True,
                  comment="Preferred language ISO code (e.g. 'fr', 'en', 'ar')."),
        sa.Column('role', sa.String(length=32), nullable=False,
                  comment="Access role: 'participant' or 'admin'."),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_users_email'), 'users', ['email'], unique=True)

    # ── workshops ──────────────────────────────────────────────────────────────
    op.create_table(
        'workshops',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('nom', sa.String(length=256), nullable=False,
                  comment='Human-readable workshop name.'),
        sa.Column('admin_id', postgresql.UUID(as_uuid=True), nullable=False,
                  comment='The User who created and administers this workshop.'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['admin_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_workshops_admin_id'), 'workshops', ['admin_id'], unique=False)

    # ── session_participants ────────────────────────────────────────────────────
    op.create_table(
        'session_participants',
        sa.Column('session_id', postgresql.UUID(as_uuid=True), nullable=False,
                  comment='The group session.'),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=False,
                  comment='The participant user.'),
        sa.Column('joined_at', sa.DateTime(timezone=True), nullable=False,
                  comment='When this user joined the session.'),
        sa.ForeignKeyConstraint(['session_id'], ['sessions.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('session_id', 'user_id'),
    )

    # ── sessions — new columns (all nullable/with defaults for backwards compat) ─
    op.add_column('sessions', sa.Column(
        'user_id', postgresql.UUID(as_uuid=True), nullable=True,
        comment='Owning user (null for legacy anonymous sessions).',
    ))
    op.add_column('sessions', sa.Column(
        'workshop_id', postgresql.UUID(as_uuid=True), nullable=True,
        comment='Workshop this session belongs to (null for individual sessions).',
    ))
    op.add_column('sessions', sa.Column(
        'mode', sa.String(length=32), nullable=False,
        server_default='individual',
        comment="Session mode: 'individual' or 'group'.",
    ))
    op.add_column('sessions', sa.Column(
        'status', sa.String(length=32), nullable=False,
        server_default='active',
        comment="Lifecycle status: 'active' or 'completed'.",
    ))

    # Update comment on sessions.id
    op.alter_column(
        'sessions', 'id',
        existing_type=postgresql.UUID(as_uuid=True),
        comment='Anonymous or authenticated session identifier.',
        existing_comment='Anonymous session identifier — never tied to a user account.',
        existing_nullable=False,
    )

    # Indexes on new FK columns
    op.create_index(op.f('ix_sessions_user_id'), 'sessions', ['user_id'], unique=False)
    op.create_index(op.f('ix_sessions_workshop_id'), 'sessions', ['workshop_id'], unique=False)

    # Foreign keys on sessions
    op.create_foreign_key(
        'fk_sessions_user_id', 'sessions', 'users', ['user_id'], ['id'],
        ondelete='SET NULL',
    )
    op.create_foreign_key(
        'fk_sessions_workshop_id', 'sessions', 'workshops', ['workshop_id'], ['id'],
        ondelete='SET NULL',
    )


def downgrade() -> None:
    op.drop_constraint('fk_sessions_workshop_id', 'sessions', type_='foreignkey')
    op.drop_constraint('fk_sessions_user_id', 'sessions', type_='foreignkey')
    op.drop_index(op.f('ix_sessions_workshop_id'), table_name='sessions')
    op.drop_index(op.f('ix_sessions_user_id'), table_name='sessions')

    op.alter_column(
        'sessions', 'id',
        existing_type=postgresql.UUID(as_uuid=True),
        comment='Anonymous session identifier — never tied to a user account.',
        existing_comment='Anonymous or authenticated session identifier.',
        existing_nullable=False,
    )

    op.drop_column('sessions', 'status')
    op.drop_column('sessions', 'mode')
    op.drop_column('sessions', 'workshop_id')
    op.drop_column('sessions', 'user_id')

    op.drop_table('session_participants')
    op.drop_index(op.f('ix_workshops_admin_id'), table_name='workshops')
    op.drop_table('workshops')
    op.drop_index(op.f('ix_users_email'), table_name='users')
    op.drop_table('users')
