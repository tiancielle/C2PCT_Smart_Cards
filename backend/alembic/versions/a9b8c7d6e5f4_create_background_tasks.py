"""create background_tasks (queue read by app/worker.py)

Revision ID: a9b8c7d6e5f4
Revises: f3a4b5c6d7e8
Create Date: 2026-12-13

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a9b8c7d6e5f4'
down_revision: Union[str, None] = 'f3a4b5c6d7e8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'background_tasks',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('kind', sa.String(64), nullable=False,
                  comment="Task type, e.g. 'observer' or 'email' (see app/worker.py HANDLERS)."),
        sa.Column('payload', postgresql.JSONB(), nullable=False,
                  comment='JSON arguments for the task handler.'),
        sa.Column('status', sa.String(16), nullable=False,
                  comment="'pending', 'running', 'done' or 'failed'."),
        sa.Column('attempts', sa.Integer(), nullable=False,
                  comment='How many times the worker has started this task.'),
        sa.Column('max_attempts', sa.Integer(), nullable=False,
                  comment="After this many failed attempts the task is marked 'failed'."),
        sa.Column('run_after', sa.DateTime(timezone=True), nullable=False,
                  comment='The task is not picked up before this time (delays and retry backoff).'),
        sa.Column('locked_at', sa.DateTime(timezone=True), nullable=True,
                  comment="When a worker claimed the task (status 'running')."),
        sa.Column('last_error', sa.Text(), nullable=True,
                  comment='Error message of the last failed attempt.'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_background_tasks_status_run_after', 'background_tasks', ['status', 'run_after'])


def downgrade() -> None:
    op.drop_index('ix_background_tasks_status_run_after', table_name='background_tasks')
    op.drop_table('background_tasks')
