"""
Research export — one row per answered card, shared by the admin and teacher CSV/Excel exports.

Row types:
  individual_answer → a participant's own answer to a card (solo or group session)
  group_answer      → the group's shared answer to a card (group sessions only)

Participants are pseudonymous: `participant_code` is a stable one-way code (same person →
same code across sessions) that can't be traced back to the account, so students can answer
freely. No emails or account IDs are exported.

Evaluations: individual sessions use the session's own values; in group sessions each member's
final evaluation fills their own rows (never the host's). `group_summary` is the host's saved
AI synthesis, repeated on every row of that session.
"""

import hashlib
import hmac

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session as DBSession

from app.core.config import settings
from app.db.models import Card, Session, SessionParticipants, User, Workshop

COLUMNS = [
    # Session
    "session_id", "session_mode", "session_status", "scenario_type", "workshop_id", "workshop_name",
    "session_created_at", "session_completed_at", "session_duration_minutes",
    # Participant
    "row_type", "participant_code", "user_role", "user_discipline", "user_niveau_etude",
    "user_experience_ia", "user_experience_recherche", "user_pays", "user_langue", "joined_session_at",
    # Card
    "card_index", "card_id", "card_phase", "card_question_text", "answered_at",
    # Individual answer
    "rating", "action_taken", "time_spent_seconds", "user_answer", "user_questions", "ai_synthesis",
    # Group answer
    "group_answer", "group_justification", "group_phase_outcome", "group_summary",
    # Evaluations (individual sessions only)
    "phase_perceived_difficulty", "pre_confidence", "post_confidence", "post_satisfaction",
    "post_cognitive_load", "transition_reflection",
]


def participant_code(user_id: str) -> str:
    """Keyed hash: stable per person, not reversible without the server secret (SECRET_KEY)."""
    digest = hmac.new(settings.SECRET_KEY.encode(), user_id.encode(), hashlib.sha256).hexdigest()
    return f"P-{digest[:10]}"


def _naive(dt):
    return dt.replace(tzinfo=None) if dt else None


def build_export_dataframe(db: DBSession, session_filter=True) -> pd.DataFrame:
    cards = {str(c.id): c for c in db.scalars(select(Card)).all()}
    users = {str(u.id): u for u in db.scalars(select(User)).all()}
    workshops = {str(w.id): w.nom for w in db.scalars(select(Workshop)).all()}
    joined = {
        (str(p.session_id), str(p.user_id)): p.joined_at
        for p in db.scalars(select(SessionParticipants)).all()
    }

    sessions = db.scalars(
        select(Session).where(Session.card_sequence.is_not(None), session_filter).order_by(Session.created_at)
    ).all()

    rows = []
    for s in sessions:
        sequence = s.card_sequence or []
        is_group = s.workshop_id is not None
        sid = str(s.id)
        difficulty = {
            e.get("phase"): e.get("perceived_difficulty")
            for e in sequence if e.get("type") == "phase_evaluation"
        }
        duration = (
            round((s.completed_at - s.created_at).total_seconds() / 60, 1)
            if s.completed_at and s.created_at else None
        )
        member_eval = {e.get("user_id"): e for e in sequence if e.get("type") == "member_evaluation"}
        summary = next((e.get("text") for e in sequence if e.get("type") == "group_summary"), None)
        base = {
            "group_summary": summary,
            "session_id": sid,
            "session_mode": s.mode,
            # Sessions completed before status tracking still say "active"
            "session_status": "completed" if s.completed_at else s.status,
            "scenario_type": s.scenario_type,
            "workshop_id": str(s.workshop_id) if s.workshop_id else None,
            "workshop_name": workshops.get(str(s.workshop_id)) if s.workshop_id else None,
            "session_created_at": _naive(s.created_at),
            "session_completed_at": _naive(s.completed_at),
            "session_duration_minutes": duration,
        }
        if not is_group:
            base.update(
                pre_confidence=s.pre_confidence,
                post_confidence=s.post_confidence,
                post_satisfaction=s.post_satisfaction,
                post_cognitive_load=s.post_cognitive_load,
                transition_reflection=s.transition_reflection,
            )

        card_index: dict[str, int] = {}  # per member (or "group"), in answer order
        for item in sequence:
            kind = item.get("type")
            if kind in ("phase_evaluation", "member_evaluation", "group_summary"):
                continue

            card_id = str(item["card_id"]) if item.get("card_id") else None
            card = cards.get(card_id) if card_id else None
            phase = item.get("phase") or (card.phase if card else None)
            row = {
                **base,
                "card_id": card_id,
                "card_phase": phase,
                "card_question_text": item.get("question_text") or (card.question_text if card else None),
                "answered_at": item.get("timestamp"),
            }

            if kind == "group_card":
                key = "group"
                row.update(
                    row_type="group_answer",
                    group_answer=item.get("answer"),
                    group_justification=item.get("justification"),
                    group_phase_outcome=item.get("outcome"),
                )
            else:
                # Older group saves have no user_id; don't credit them to the host
                owner = item.get("user_id") or (str(s.user_id) if s.user_id and not is_group else None)
                key = owner or ("unknown" if is_group else "anonymous")
                user = users.get(owner) if owner else None
                row.update(
                    row_type="individual_answer",
                    participant_code=participant_code(owner) if owner else ("unknown" if is_group else "guest"),
                    user_role=user.role if user else None,
                    user_discipline=user.discipline if user else None,
                    user_niveau_etude=user.niveau_etude if user else None,
                    user_experience_ia=user.experience_ia if user else None,
                    user_experience_recherche=user.experience_recherche if user else None,
                    user_pays=user.pays if user else None,
                    user_langue=user.langue if user else None,
                    joined_session_at=_naive(joined.get((sid, owner))) if is_group else None,
                    rating=item.get("rating"),
                    action_taken=item.get("action_taken"),
                    time_spent_seconds=item.get("time_spent_seconds"),
                    user_answer=item.get("user_answer"),
                    user_questions=item.get("user_questions"),
                    ai_synthesis=item.get("ai_synthesis"),
                    phase_perceived_difficulty=difficulty.get(phase) if not is_group else None,
                )
                if is_group and owner in member_eval:
                    ev = member_eval[owner]
                    row.update({k: ev.get(k) for k in (
                        "post_confidence", "post_satisfaction", "post_cognitive_load", "transition_reflection")})

            row["card_index"] = card_index.get(key, 0)
            card_index[key] = row["card_index"] + 1
            rows.append(row)

    return pd.DataFrame(rows, columns=COLUMNS)
