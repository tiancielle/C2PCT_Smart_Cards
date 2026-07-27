"""
C2PCT API Router — Phase 1 (Data Collection) endpoints.

Endpoints:
  POST /api/sessions                         → Create anonymous session
  GET  /api/cards                            → List all cards grouped by phase
  POST /api/sessions/{session_id}/complete   → Submit interaction sequence

All routes are stateless. Ongoing state is persisted in PostgreSQL.
No authentication — users are identified solely by their UUID session_id.
(Guidelines.md §2 — Data Minimization, §3 — Stateless APIs)
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import select

from app.db.database import get_db
from app.db.models import Card, CardPhase
from app.db import crud
from app.schemas.session import (
    SessionCreateResponse,
    CompleteSessionRequest,
    CompleteSessionResponse,
    CardOut,
    CardsGroupedByPhase,
    CardPhaseEnum,
)

router = APIRouter(prefix="/api", tags=["C2PCT"])

# Type alias for the DB dependency injection
DbDep = Annotated[DBSession, Depends(get_db)]


# ─── POST /api/sessions ────────────────────────────────────────────────────────

@router.post(
    "/sessions",
    response_model=SessionCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Initialize an anonymous session",
    description=(
        "Creates a new anonymous session and returns a UUID that the frontend "
        "stores in local state (Zustand). No user account is created or linked."
    ),
)
def create_session(db: DbDep) -> SessionCreateResponse:
    session = crud.create_session(db)
    return SessionCreateResponse(
        session_id=session.id,
        created_at=session.created_at,
    )


# ─── GET /api/cards ────────────────────────────────────────────────────────────

@router.get(
    "/cards",
    response_model=CardsGroupedByPhase,
    status_code=status.HTTP_200_OK,
    summary="Retrieve all cards grouped by C2PCT phase",
    description=(
        "Returns the full card deck, pre-grouped by phase and sorted by "
        "`order_in_phase`. The frontend shuffles within each phase locally "
        "to avoid unnecessary API calls."
    ),
)
def get_cards(db: DbDep) -> CardsGroupedByPhase:
    stmt = select(Card).order_by(Card.phase, Card.order_in_phase)
    cards = db.scalars(stmt).all()

    grouped = CardsGroupedByPhase()
    phase_map: dict[str, list[CardOut]] = {
        CardPhaseEnum.PROBLEM_FOCUSED.value: grouped.problem_focused,
        CardPhaseEnum.SOLUTION_FOCUSED.value: grouped.solution_focused,
        CardPhaseEnum.CONTINUOUS_DEVELOPMENT.value: grouped.continuous_development,
    }

    for card in cards:
        card_out = CardOut.model_validate(card)
        # card.phase is stored as a plain string matching CardPhaseEnum values
        phase_list = phase_map.get(card.phase)
        if phase_list is not None:
            phase_list.append(card_out)

    return grouped


# ─── POST /api/sessions/{session_id}/complete ─────────────────────────────────

@router.post(
    "/sessions/{session_id}/complete",
    response_model=CompleteSessionResponse,
    status_code=status.HTTP_200_OK,
    summary="Submit the complete interaction sequence for a session",
    description=(
        "Receives the ordered list of card interactions recorded by the frontend "
        "and writes it to the JSONB `card_sequence` column on the session row. "
        "Returns 404 if the session_id is unknown, 409 if already completed."
    ),
)
def complete_session(
    session_id: uuid.UUID,
    payload: CompleteSessionRequest,
    db: DbDep,
) -> CompleteSessionResponse:
    session = crud.get_session(db, session_id)

    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )

    if session.completed_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Session {session_id} has already been completed.",
        )

    completed = crud.complete_session(db, session, payload.interactions)

    return CompleteSessionResponse(
        session_id=completed.id,
        completed_at=completed.completed_at,
        interaction_count=len(payload.interactions),
    )
