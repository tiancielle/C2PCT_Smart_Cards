"""
SQLAlchemy ORM models for the C2PCT Card Deck.

Rules (from Guidelines.md):
  - NEVER alter the schema manually; use Alembic migrations.
  - JSONB for the card_sequence column so interaction data is flexible.
  - No raw SQL — strictly ORM methods.

Typing convention: Python 3.11+ built-in union syntax (X | None).
"""

import enum
import json
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import DateTime, String, Text
from sqlalchemy import types as sa_types
from sqlalchemy.dialects.postgresql import JSONB as PG_JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base


# ─── Portable Column Types ─────────────────────────────────────────────────────
# These TypeDecorators delegate to native PG types on PostgreSQL,
# and fall back to SQLite-compatible types in tests (no code changes needed).

class PortableUUID(sa_types.TypeDecorator):  # type: ignore[type-arg]
    """UUID stored as native UUID on PostgreSQL, as Text on SQLite."""
    impl = sa_types.Text
    cache_ok = True

    def load_dialect_impl(self, dialect: Any) -> Any:
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_UUID(as_uuid=True))
        return dialect.type_descriptor(sa_types.Text())

    def process_bind_param(self, value: Any, dialect: Any) -> Any:
        if value is None:
            return None
        return str(value) if dialect.name != "postgresql" else value

    def process_result_value(self, value: Any, dialect: Any) -> uuid.UUID | None:
        if value is None:
            return None
        if isinstance(value, uuid.UUID):
            return value
        return uuid.UUID(str(value))


class PortableJSONB(sa_types.TypeDecorator):  # type: ignore[type-arg]
    """JSONB on PostgreSQL, JSON-serialised Text on SQLite."""
    impl = sa_types.Text
    cache_ok = True

    def load_dialect_impl(self, dialect: Any) -> Any:
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_JSONB())
        return dialect.type_descriptor(sa_types.Text())

    def process_bind_param(self, value: Any, dialect: Any) -> Any:
        if value is None:
            return None
        if dialect.name != "postgresql":
            return json.dumps(value)
        return value

    def process_result_value(self, value: Any, dialect: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, str):
            return json.loads(value)
        return value


# ─── Enums ────────────────────────────────────────────────────────────────────

class CardPhase(str, enum.Enum):
    """The three C2PCT methodology phases a card can belong to."""
    PROBLEM_FOCUSED = "problem_focused"
    SOLUTION_FOCUSED = "solution_focused"
    CONTINUOUS_DEVELOPMENT = "continuous_development"


# ─── Card Model ───────────────────────────────────────────────────────────────

class Card(Base):
    """
    Represents a single C2PCT methodology card.
    Cards are seeded at startup and are read-only during normal operation.
    """

    __tablename__ = "cards"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    phase: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        index=True,
        comment="The C2PCT phase this card belongs to.",
    )
    question_text: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="The prompt/question displayed to the user on the card.",
    )
    order_in_phase: Mapped[int] = mapped_column(
        nullable=False,
        default=0,
        comment="Display order within the phase (0-indexed).",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def __repr__(self) -> str:
        return f"<Card id={self.id} phase={self.phase} order={self.order_in_phase}>"


# ─── Session Model ────────────────────────────────────────────────────────────

class Session(Base):
    """
    Represents an anonymous user session.

    card_sequence (JSONB):
        Stores the full chronological list of card interactions as a JSON array.
        Each element conforms to the CardInteraction Pydantic schema.
        Using JSONB keeps the relational schema stable even as new interaction
        fields are added during data collection.
    """

    __tablename__ = "sessions"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
        comment="Anonymous session identifier — never tied to a user account.",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        comment="UTC timestamp when the session was initialized.",
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
        comment="UTC timestamp when the session was completed.",
    )
    card_sequence: Mapped[Any | None] = mapped_column(
        PortableJSONB(),
        nullable=True,
        default=None,
        comment=(
            "JSONB array of card interactions. "
            "Populated by POST /api/sessions/{session_id}/complete."
        ),
    )

    def __repr__(self) -> str:
        return f"<Session id={self.id} completed_at={self.completed_at}>"
