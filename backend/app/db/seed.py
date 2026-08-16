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
# Each tuple: (phase, order_in_phase, question_text, fos_type)

CARDS: list[tuple[str, int, str, str | None]] = [
    # ── Deck A: Understand ──────────────────────────────────────────────────
    (CardPhase.UNDERSTAND.value, 0, "What problem are we actually trying to solve?", None),
    (CardPhase.UNDERSTAND.value, 1, "Who is affected by this problem?", None),
    (CardPhase.UNDERSTAND.value, 2, "What do we already know about the situation?", None),
    (CardPhase.UNDERSTAND.value, 3, "What are the limits or constraints we must respect?", None),
    (CardPhase.UNDERSTAND.value, 4, "What does success look like here?", None),
    (CardPhase.UNDERSTAND.value, 5, "Who are the key people involved in this problem?", None),
    (CardPhase.UNDERSTAND.value, 6, "What information is still missing?", None),
    (CardPhase.UNDERSTAND.value, 7, "How would you restate this problem in your own words?", None),

    # ── Deck B: Decompose ───────────────────────────────────────────────────
    (CardPhase.DECOMPOSE.value, 0, "Can this problem be split into smaller parts?", None),
    (CardPhase.DECOMPOSE.value, 1, "What is the very first sub-problem to solve?", None),
    (CardPhase.DECOMPOSE.value, 2, "How do the sub-problems depend on each other?", None),
    (CardPhase.DECOMPOSE.value, 3, "What order should we tackle these parts in?", None),
    (CardPhase.DECOMPOSE.value, 4, "Which part is hardest, and which is easiest?", None),
    (CardPhase.DECOMPOSE.value, 5, "What would a simpler version of this problem look like?", None),
    (CardPhase.DECOMPOSE.value, 6, "Can any part be solved on its own?", None),
    (CardPhase.DECOMPOSE.value, 7, "How do the pieces fit back together?", None),

    # ── Deck C: Structure ───────────────────────────────────────────────────
    (CardPhase.STRUCTURE.value, 0, "What is your plan to reach a solution?", None),
    (CardPhase.STRUCTURE.value, 1, "What reasoning links your evidence to your conclusion?", None),
    (CardPhase.STRUCTURE.value, 2, "Is there a pattern you can rely on here?", None),
    (CardPhase.STRUCTURE.value, 3, "What strategy have you chosen, and why?", None),
    (CardPhase.STRUCTURE.value, 4, "What would happen if you reasoned in the opposite direction?", None),
    (CardPhase.STRUCTURE.value, 5, "What known properties or rules apply to this case?", None),
    (CardPhase.STRUCTURE.value, 6, "Could an equation or formula capture this relationship?", None),
    (CardPhase.STRUCTURE.value, 7, "What is the next logical step from where you are?", None),

    # ── Deck D: Transfer & Generalize ────────────────────────────────────────
    (CardPhase.TRANSFER_GENERALIZE.value, 0, "Have you solved something like this before?", None),
    (CardPhase.TRANSFER_GENERALIZE.value, 1, "What other situation does this problem remind you of?", None),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Could this solution be reused elsewhere?", None),
    (CardPhase.TRANSFER_GENERALIZE.value, 3, "What general rule can you draw from this case?", None),
    (CardPhase.TRANSFER_GENERALIZE.value, 4, "Would this approach still work with different numbers or conditions?", None),
    (CardPhase.TRANSFER_GENERALIZE.value, 5, "What stays true no matter the context?", None),
    (CardPhase.TRANSFER_GENERALIZE.value, 6, "How could you adapt this solution to a new problem?", None),

    # ── Deck E: Communicate ─────────────────────────────────────────────────
    (CardPhase.COMMUNICATE.value, 0, "How would you explain this to someone new?", None),
    (CardPhase.COMMUNICATE.value, 1, "What diagram or drawing would make this clearer?", None),
    (CardPhase.COMMUNICATE.value, 2, "What is the one sentence that sums up your idea?", None),
    (CardPhase.COMMUNICATE.value, 3, "Who needs to hear this, and how should you say it?", None),
    (CardPhase.COMMUNICATE.value, 4, "What visual would help others follow your reasoning?", None),
    (CardPhase.COMMUNICATE.value, 5, "How do you make a complex idea sound simple?", None),
    (CardPhase.COMMUNICATE.value, 6, "What question would you ask to check understanding?", None),

    # ── Deck F: Evaluate & Improve ──────────────────────────────────────────
    (CardPhase.EVALUATE_IMPROVE.value, 0, "How do you know your solution actually works?", None),
    (CardPhase.EVALUATE_IMPROVE.value, 1, "What would make this solution even better?", None),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "What did you assume that might be wrong?", None),
    (CardPhase.EVALUATE_IMPROVE.value, 3, "Where could this solution fail?", None),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "What creative alternative haven't you tried yet?", None),
    (CardPhase.EVALUATE_IMPROVE.value, 5, "How would you test this against a new case?", None),
    (CardPhase.EVALUATE_IMPROVE.value, 6, "What is the weakest part of your current answer?", None),

    # ── Deck G: Metacognition ───────────────────────────────────────────────
    (CardPhase.METACOGNITION.value, 0, "What did you learn about how you think?", None),
    (CardPhase.METACOGNITION.value, 1, "Where did you get stuck, and why?", None),
    (CardPhase.METACOGNITION.value, 2, "What would you do differently next time?", None),
    (CardPhase.METACOGNITION.value, 3, "What strategy worked best for you today?", None),
    (CardPhase.METACOGNITION.value, 4, "How confident are you in your reasoning, and why?", None),
    (CardPhase.METACOGNITION.value, 5, "What surprised you during this process?", None),
    (CardPhase.METACOGNITION.value, 6, "What question are you still asking yourself?", None),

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
        Card(phase=phase, order_in_phase=order, question_text=question, fos_type=fos_type)
        for phase, order, question, fos_type in CARDS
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

