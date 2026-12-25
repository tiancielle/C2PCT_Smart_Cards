"""
Shared pytest fixtures for the C2PCT backend test suite.

Uses an in-memory SQLite database with StaticPool so all connections
(including those made from the TestClient's worker threads) share
the same database — the standard pattern for FastAPI+SQLAlchemy tests.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session as DBSession
from sqlalchemy.pool import StaticPool

# Force all models to register on Base.metadata before anything else
import app.db.models  # noqa: F401

from app.main import app
from app.core import rate_limit
from app.db import database
from app.db.database import Base, get_db
from app.db.models import Card, CardPhase

# ─── SQLite in-memory engine with StaticPool ────────────────────────────────────
# StaticPool ensures every .connect() call returns the *same* underlying
# connection, so tables created in one thread are visible in another.
test_engine = create_engine(
    "sqlite://",  # pure in-memory, no file
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)

TestSessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=test_engine,
)


def override_get_db():
    """Dependency override: yield a test DB session instead of the production one."""
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture(scope="function")
def setup_database():
    """
    Create all tables before each test and drop them after.
    Ensures every test starts with a clean state.
    """
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture(autouse=True)
def _fresh_auth_limits():
    """Every test starts with empty /auth attempt counters (they are process-wide)."""
    rate_limit.reset_all()
    yield
    rate_limit.reset_all()


@pytest.fixture(scope="function")
def client(setup_database) -> TestClient:
    """
    Return a TestClient with the production DB dependency overridden.
    Depends explicitly on setup_database so tables exist before any request.
    """
    app.dependency_overrides[get_db] = override_get_db
    # Code that opens its own DB session (background tasks, websockets) must hit the test DB too
    database._SessionLocal = TestSessionLocal
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    database._SessionLocal = None


@pytest.fixture(scope="function")
def db(setup_database) -> DBSession:
    """Yield a raw DB session for direct model manipulation in tests."""
    session = TestSessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture(scope="function")
def seeded_cards(client: TestClient, db: DBSession) -> list[Card]:
    """
    Insert a small set of cards (one per phase) directly into the test DB
    and also ensure the client dependency override is active.
    """
    cards = [
        Card(
            phase=CardPhase.UNDERSTAND.value,
            order_in_phase=0,
            question_text="What is the core problem?",
        ),
        Card(
            phase=CardPhase.DECOMPOSE.value,
            order_in_phase=0,
            question_text="What is the simplest solution?",
        ),
        Card(
            phase=CardPhase.STRUCTURE.value,
            order_in_phase=0,
            question_text="What did you learn?",
        ),
    ]
    db.add_all(cards)
    db.commit()
    for c in cards:
        db.refresh(c)
    return cards
