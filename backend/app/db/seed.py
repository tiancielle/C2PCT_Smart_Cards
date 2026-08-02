"""
Seed script: populates the `cards` table with C2PCT methodology questions across 7 decks.

Run inside the backend container (after migrations):
    python -m app.db.seed
"""

import logging
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import select, delete

from app.db.database import get_engine, get_session_local, Base
from app.db.models import Card, CardPhase

logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)

# ─── Card data (7 Decks from design.html) ──────────────────────────────────────
# Each tuple: (phase, order_in_phase, question_text)

CARDS: list[tuple[str, int, str]] = [
    # ── Deck A: Understand ──────────────────────────────────────────────────
    (CardPhase.UNDERSTAND.value, 0, "What problem are we actually trying to solve?"),
    (CardPhase.UNDERSTAND.value, 1, "Who is affected by this problem?"),
    (CardPhase.UNDERSTAND.value, 2, "What do we already know about the situation?"),
    (CardPhase.UNDERSTAND.value, 3, "What are the limits or constraints we must respect?"),
    (CardPhase.UNDERSTAND.value, 4, "What does success look like here?"),
    (CardPhase.UNDERSTAND.value, 5, "Who are the key people involved in this problem?"),
    (CardPhase.UNDERSTAND.value, 6, "What information is still missing?"),
    (CardPhase.UNDERSTAND.value, 7, "How would you restate this problem in your own words?"),

    # ── Deck B: Decompose ───────────────────────────────────────────────────
    (CardPhase.DECOMPOSE.value, 0, "Can this problem be split into smaller parts?"),
    (CardPhase.DECOMPOSE.value, 1, "What is the very first sub-problem to solve?"),
    (CardPhase.DECOMPOSE.value, 2, "How do the sub-problems depend on each other?"),
    (CardPhase.DECOMPOSE.value, 3, "What order should we tackle these parts in?"),
    (CardPhase.DECOMPOSE.value, 4, "Which part is hardest, and which is easiest?"),
    (CardPhase.DECOMPOSE.value, 5, "What would a simpler version of this problem look like?"),
    (CardPhase.DECOMPOSE.value, 6, "Can any part be solved on its own?"),
    (CardPhase.DECOMPOSE.value, 7, "How do the pieces fit back together?"),

    # ── Deck C: Structure ───────────────────────────────────────────────────
    (CardPhase.STRUCTURE.value, 0, "What is your plan to reach a solution?"),
    (CardPhase.STRUCTURE.value, 1, "What reasoning links your evidence to your conclusion?"),
    (CardPhase.STRUCTURE.value, 2, "Is there a pattern you can rely on here?"),
    (CardPhase.STRUCTURE.value, 3, "What strategy have you chosen, and why?"),
    (CardPhase.STRUCTURE.value, 4, "What would happen if you reasoned in the opposite direction?"),
    (CardPhase.STRUCTURE.value, 5, "What known properties or rules apply to this case?"),
    (CardPhase.STRUCTURE.value, 6, "Could an equation or formula capture this relationship?"),
    (CardPhase.STRUCTURE.value, 7, "What is the next logical step from where you are?"),

    # ── Deck D: Transfer & Generalize ────────────────────────────────────────
    (CardPhase.TRANSFER_GENERALIZE.value, 0, "Have you solved something like this before?"),
    (CardPhase.TRANSFER_GENERALIZE.value, 1, "What other situation does this problem remind you of?"),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Could this solution be reused elsewhere?"),
    (CardPhase.TRANSFER_GENERALIZE.value, 3, "What general rule can you draw from this case?"),
    (CardPhase.TRANSFER_GENERALIZE.value, 4, "Would this approach still work with different numbers or conditions?"),
    (CardPhase.TRANSFER_GENERALIZE.value, 5, "What stays true no matter the context?"),
    (CardPhase.TRANSFER_GENERALIZE.value, 6, "How could you adapt this solution to a new problem?"),

    # ── Deck E: Communicate ─────────────────────────────────────────────────
    (CardPhase.COMMUNICATE.value, 0, "How would you explain this to someone new?"),
    (CardPhase.COMMUNICATE.value, 1, "What diagram or drawing would make this clearer?"),
    (CardPhase.COMMUNICATE.value, 2, "What is the one sentence that sums up your idea?"),
    (CardPhase.COMMUNICATE.value, 3, "Who needs to hear this, and how should you say it?"),
    (CardPhase.COMMUNICATE.value, 4, "What visual would help others follow your reasoning?"),
    (CardPhase.COMMUNICATE.value, 5, "How do you make a complex idea sound simple?"),
    (CardPhase.COMMUNICATE.value, 6, "What question would you ask to check understanding?"),

    # ── Deck F: Evaluate & Improve ──────────────────────────────────────────
    (CardPhase.EVALUATE_IMPROVE.value, 0, "How do you know your solution actually works?"),
    (CardPhase.EVALUATE_IMPROVE.value, 1, "What would make this solution even better?"),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "What did you assume that might be wrong?"),
    (CardPhase.EVALUATE_IMPROVE.value, 3, "Where could this solution fail?"),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "What creative alternative haven't you tried yet?"),
    (CardPhase.EVALUATE_IMPROVE.value, 5, "How would you test this against a new case?"),
    (CardPhase.EVALUATE_IMPROVE.value, 6, "What is the weakest part of your current answer?"),

    # ── Deck G: Metacognition ───────────────────────────────────────────────
    (CardPhase.METACOGNITION.value, 0, "What did you learn about how you think?"),
    (CardPhase.METACOGNITION.value, 1, "Where did you get stuck, and why?"),
    (CardPhase.METACOGNITION.value, 2, "What would you do differently next time?"),
    (CardPhase.METACOGNITION.value, 3, "What strategy worked best for you today?"),
    (CardPhase.METACOGNITION.value, 4, "How confident are you in your reasoning, and why?"),
    (CardPhase.METACOGNITION.value, 5, "What surprised you during this process?"),
    (CardPhase.METACOGNITION.value, 6, "What question are you still asking yourself?"),

]


def seed(db: DBSession, force: bool = False) -> None:
    """Insert seed cards. If force is True, clear existing cards first."""
    if force:
        db.execute(delete(Card))
        db.commit()
    else:
        existing = db.scalars(select(Card)).first()
        if existing:
            log.info("Cards table already has data — checking if 7 decks are missing...")
            has_understand = db.scalars(select(Card).where(Card.phase == CardPhase.UNDERSTAND.value)).first()
            if has_understand:
                log.info("7-deck cards already seeded — skipping.")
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
        seed(db, force=True)
    log.info("Done.")

