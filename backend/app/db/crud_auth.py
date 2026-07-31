"""
Auth CRUD operations — create and look up User records.

All DB interactions go through SQLAlchemy ORM (no raw SQL).
Password hashing is delegated to app.core.security.
"""

import uuid
from sqlalchemy import select
from sqlalchemy.orm import Session as DBSession

from app.db.models import User
from app.core.security import get_password_hash
from app.schemas.auth import RegisterRequest


def get_user_by_email(db: DBSession, email: str) -> User | None:
    """Return the User with the given email, or None if not found."""
    stmt = select(User).where(User.email == email.lower())
    return db.scalars(stmt).first()


def get_user_by_id(db: DBSession, user_id: uuid.UUID) -> User | None:
    """Return the User with the given UUID, or None if not found."""
    stmt = select(User).where(User.id == user_id)
    return db.scalars(stmt).first()


def create_user(db: DBSession, payload: RegisterRequest) -> User:
    """
    Hash the password, create a User row, and return the persisted model.
    Raises IntegrityError if email is already taken (caught in the router).
    """
    user = User(
        id=uuid.uuid4(),
        email=payload.email,
        hashed_password=get_password_hash(payload.password),
        discipline=payload.discipline,
        niveau_etude=payload.niveau_etude,
        experience_ia=payload.experience_ia,
        experience_recherche=payload.experience_recherche,
        pays=payload.pays,
        langue=payload.langue,
        role="participant",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user
