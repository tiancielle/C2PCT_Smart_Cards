"""enable_rls

Revision ID: d566e04dfaa3
Revises: 4b83b9e93a2a
Create Date: 2026-08-18 14:45:02.741823

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd566e04dfaa3'
down_revision: Union[str, None] = '4b83b9e93a2a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Enable RLS to satisfy Supabase security warnings for tables exposed to PostgREST.
    # Note: Our FastAPI backend connects using the postgres role which bypasses RLS, 
    # so we don't need to define any specific policies for the backend to work.
    op.execute("ALTER TABLE public.agent_messages ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE public.agent_conversations ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE public.cognitive_events ENABLE ROW LEVEL SECURITY;")


def downgrade() -> None:
    op.execute("ALTER TABLE public.agent_messages DISABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE public.agent_conversations DISABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE public.cognitive_events DISABLE ROW LEVEL SECURITY;")
