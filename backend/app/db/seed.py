"""
Seed script: populates the `cards` table with C2PCT methodology questions.

Run inside the backend container (after migrations):
    python -m app.db.seed

Or from the project root with the venv active:
    PYTHONPATH=backend backend/.venv/bin/python -m app.db.seed
"""

import logging
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import select

from app.db.database import get_engine, get_session_local, Base
from app.db.models import Card, CardPhase

logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)

# ─── Card data ─────────────────────────────────────────────────────────────────
# Each tuple: (phase, order_in_phase, question_text)

CARDS: list[tuple[str, int, str]] = [
    # ── Problem-Focused ────────────────────────────────────────────────────────
    (CardPhase.PROBLEM_FOCUSED.value, 0,
     "In one sentence, what is the core problem you are trying to solve?"),
    (CardPhase.PROBLEM_FOCUSED.value, 1,
     "Who is affected by this problem, and how do you know they experience it?"),
    (CardPhase.PROBLEM_FOCUSED.value, 2,
     "What assumptions are you making about the problem? Which of them could be wrong?"),
    (CardPhase.PROBLEM_FOCUSED.value, 3,
     "If you removed one constraint right now, how would the problem change?"),
    (CardPhase.PROBLEM_FOCUSED.value, 4,
     "What does 'success' look like for this problem? How would you measure it?"),
    (CardPhase.PROBLEM_FOCUSED.value, 5,
     "What is the root cause? Keep asking 'why?' until you reach it."),
    (CardPhase.PROBLEM_FOCUSED.value, 6,
     "What data would you need to confirm the problem exists at scale?"),

    # ── Solution-Focused ───────────────────────────────────────────────────────
    (CardPhase.SOLUTION_FOCUSED.value, 0,
     "What is the simplest possible version of a solution you could test today?"),
    (CardPhase.SOLUTION_FOCUSED.value, 1,
     "What existing tools or patterns could you reuse rather than build from scratch?"),
    (CardPhase.SOLUTION_FOCUSED.value, 2,
     "If you had to decompose this solution into independent sub-problems, what would they be?"),
    (CardPhase.SOLUTION_FOCUSED.value, 3,
     "How does your solution scale? What breaks first as usage grows 10×?"),
    (CardPhase.SOLUTION_FOCUSED.value, 4,
     "What pattern or algorithm best models this problem? (e.g. search, sort, graph traversal)"),
    (CardPhase.SOLUTION_FOCUSED.value, 5,
     "What is the worst-case input, and does your solution still behave correctly?"),
    (CardPhase.SOLUTION_FOCUSED.value, 6,
     "Could this solution be generalised to solve a broader class of problems?"),

    # ── Continuous Development ─────────────────────────────────────────────────
    (CardPhase.CONTINUOUS_DEVELOPMENT.value, 0,
     "What did you learn from this iteration that will change your next one?"),
    (CardPhase.CONTINUOUS_DEVELOPMENT.value, 1,
     "What would you do differently if you were starting from scratch today?"),
    (CardPhase.CONTINUOUS_DEVELOPMENT.value, 2,
     "Which part of your solution is hardest to change later, and is that acceptable?"),
    (CardPhase.CONTINUOUS_DEVELOPMENT.value, 3,
     "How will you know when the solution is 'good enough' and should stop evolving?"),
    (CardPhase.CONTINUOUS_DEVELOPMENT.value, 4,
     "What feedback loops are in place so you can detect regressions early?"),
    (CardPhase.CONTINUOUS_DEVELOPMENT.value, 5,
     "Who else should review or challenge your solution before it goes live?"),
    (CardPhase.CONTINUOUS_DEVELOPMENT.value, 6,
     "What documentation would a new team member need to maintain this solution?"),
]


def seed(db: DBSession) -> None:
    """Insert seed cards if the table is empty."""
    existing = db.scalars(select(Card)).first()
    if existing:
        log.info("Cards table already has data — skipping seed.")
        return

    cards = [
        Card(phase=phase, order_in_phase=order, question_text=question)
        for phase, order, question in CARDS
    ]
    db.add_all(cards)
    db.commit()
    log.info(f"Seeded {len(cards)} cards successfully.")


if __name__ == "__main__":
    engine = get_engine()
    log.info("Creating tables (if they don't exist) and seeding cards…")
    Base.metadata.create_all(bind=engine)
    SessionLocal = get_session_local()
    with SessionLocal() as db:
        seed(db)
    log.info("Done.")
