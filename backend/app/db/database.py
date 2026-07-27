"""Database session and engine setup."""

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session, DeclarativeBase
from app.core.config import settings


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy ORM models."""
    pass


# Lazily initialised so that importing this module during unit tests
# (which use SQLite) does NOT immediately try to load the psycopg2 driver.
_engine = None
_SessionLocal = None


def _get_engine():
    global _engine
    if _engine is None:
        _engine = create_engine(
            settings.DATABASE_URL,
            pool_pre_ping=True,
            pool_size=10,
            max_overflow=20,
        )
    return _engine


def _get_session_factory():
    global _SessionLocal
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=_get_engine()
        )
    return _SessionLocal


def get_db() -> Session:
    """FastAPI dependency: yields a database session and ensures it is closed."""
    factory = _get_session_factory()
    db = factory()
    try:
        yield db
    finally:
        db.close()


# ── Convenience accessors for Alembic env.py and seed.py ─────────────────────

def get_engine():
    """Return the SQLAlchemy engine (initialised on first call)."""
    return _get_engine()


def get_session_local():
    """Return the SessionLocal factory (initialised on first call)."""
    return _get_session_factory()
