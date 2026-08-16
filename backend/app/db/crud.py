"""
CRUD helpers for the Session model.

All database access goes through SQLAlchemy ORM methods — no raw SQL,
no f-string queries (Guidelines.md §2).

Typing convention: Python 3.11+ built-in generics (X | None, list[X]).
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy.orm import Session as DBSession

from app.db.models import Session
from app.schemas.session import CardInteraction


def create_session(db: DBSession, scenario_type: str | None = None, user_id: uuid.UUID | None = None) -> Session:
    """
    Insert a new Session row and return it.
    If user_id is provided (authenticated user), the session is linked to them.
    """
    new_session = Session(scenario_type=scenario_type, user_id=user_id)
    db.add(new_session)
    db.commit()
    db.refresh(new_session)
    return new_session


def create_group_session(db: DBSession) -> Session:
    new_session = Session(mode="group")
    db.add(new_session)
    db.commit()
    db.refresh(new_session)
    return new_session


def get_session(db: DBSession, session_id: uuid.UUID) -> Session | None:
    """Return the Session with the given UUID, or None if not found."""
    return db.get(Session, session_id)


def complete_session(
    db: DBSession,
    session: Session,
    interactions: list[CardInteraction],
) -> Session:
    """
    Serialize the validated list of CardInteraction objects to plain dicts
    and persist them in the JSONB card_sequence column.

    Pydantic validation has already run on `interactions` before this is called,
    so writing to JSONB is safe.
    """
    session.card_sequence = [
        interaction.model_dump(mode="json") for interaction in interactions
    ]
    session.completed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(session)
    return session


def add_interaction(
    db: DBSession,
    session: Session,
    interaction: CardInteraction,
) -> Session:
    """
    Append a single CardInteraction to the session's card_sequence JSONB array.
    This supports incremental saves for the AI Coach workflow.
    """
    current_sequence = session.card_sequence or []
    # Reassigning the list forces SQLAlchemy to detect the JSONB mutation
    current_sequence.append(interaction.model_dump(mode="json"))
    session.card_sequence = list(current_sequence)
    
    db.commit()
    db.refresh(session)
    return session
