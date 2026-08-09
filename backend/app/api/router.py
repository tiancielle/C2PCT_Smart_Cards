"""
C2PCT API Router — Phase 1 (Data Collection) endpoints.

Endpoints:
  POST /api/sessions                         → Create anonymous session
  GET  /api/cards                            → List all cards grouped by phase
  POST /api/sessions/{session_id}/complete   → Submit interaction sequence
  POST /api/sessions/{session_id}/coach      → Submit single interaction and get AI coaching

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
from app.db import crud, crud_card
from app.schemas.session import (
    SessionCreateRequest,
    SessionCreateResponse,
    CompleteSessionRequest,
    CompleteSessionResponse,
    SessionResultsResponse,
    PhaseEvaluation,
    CardInteraction,
    CardOut,
    CardsGroupedByPhase,
    CardPhaseEnum,
    CardCreate,
    CardUpdate,
)
from app.schemas.ai import CoachRequest, CoachResponse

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
def create_session(
    db: DbDep,
    body: SessionCreateRequest | None = None,
) -> SessionCreateResponse:
    scenario_type = body.scenario_type if body else None
    session = crud.create_session(db, scenario_type=scenario_type)
    # Store pre-session confidence if provided
    if body and body.pre_confidence is not None:
        session.pre_confidence = body.pre_confidence
        db.commit()
        db.refresh(session)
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
        CardPhaseEnum.UNDERSTAND.value: grouped.understand,
        CardPhaseEnum.DECOMPOSE.value: grouped.decompose,
        CardPhaseEnum.STRUCTURE.value: grouped.structure,
        CardPhaseEnum.TRANSFER_GENERALIZE.value: grouped.transfer_generalize,
        CardPhaseEnum.COMMUNICATE.value: grouped.communicate,
        CardPhaseEnum.EVALUATE_IMPROVE.value: grouped.evaluate_improve,
        CardPhaseEnum.METACOGNITION.value: grouped.metacognition,
    }

    for card in cards:
        card_out = CardOut.model_validate(card)
        # card.phase is stored as a plain string matching CardPhaseEnum values
        phase_list = phase_map.get(card.phase)
        if phase_list is not None:
            phase_list.append(card_out)

    return grouped


@router.post(
    "/cards",
    response_model=CardOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new card",
)
def create_card(card_in: CardCreate, db: DbDep) -> CardOut:
    return crud_card.create_card(db, card_in)


@router.put(
    "/cards/{card_id}",
    response_model=CardOut,
    summary="Update an existing card",
)
def update_card(card_id: uuid.UUID, card_in: CardUpdate, db: DbDep) -> CardOut:
    card = crud_card.get_card(db, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    return crud_card.update_card(db, card, card_in)


@router.delete(
    "/cards/{card_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a card",
)
def delete_card(card_id: uuid.UUID, db: DbDep):
    card = crud_card.get_card(db, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    crud_card.delete_card(db, card)
    return None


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
    from app.agents.observer import run_observer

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

    # Store post-session evaluation fields
    if payload.post_confidence is not None:
        completed.post_confidence = payload.post_confidence
    if payload.post_satisfaction is not None:
        completed.post_satisfaction = payload.post_satisfaction
    if payload.post_cognitive_load is not None:
        completed.post_cognitive_load = payload.post_cognitive_load
    if payload.transition_reflection is not None:
        completed.transition_reflection = payload.transition_reflection

    # Embed phase evaluations into the card sequence JSONB as a special entry
    if payload.phase_evaluations:
        sequence = completed.card_sequence or []
        for pe in payload.phase_evaluations:
            sequence.append({
                "type": "phase_evaluation",
                "phase": pe.phase,
                "perceived_difficulty": pe.perceived_difficulty,
            })
        completed.card_sequence = sequence

    db.commit()

    # Run the cognitive observer to extract scientific insights
    try:
        run_observer(completed.id, db)
    except Exception as e:
        import logging
        logging.getLogger(__name__).error(f"Failed to run observer for session {completed.id}: {e}")

    return CompleteSessionResponse(
        session_id=completed.id,
        completed_at=completed.completed_at,
        interaction_count=len(payload.interactions),
    )


# ─── POST /api/sessions/{session_id}/coach ────────────────────────────────────

import logging as _logging
_coach_logger = _logging.getLogger(__name__)

@router.post(
    "/sessions/{session_id}/coach",
    response_model=CoachResponse,
    status_code=status.HTTP_200_OK,
    summary="Submit an interaction and get AI Cognitive Coach feedback",
    description=(
        "Saves the user's answer incrementally to the session's JSONB array, "
        "then runs the LangGraph multi-agent pipeline (Facilitator → Coach/Creativity) "
        "to generate contextual AI feedback. Falls back to rule-based feedback "
        "if the LLM is unavailable."
    ),
)
def get_coaching_feedback(
    session_id: uuid.UUID,
    payload: CoachRequest,
    db: DbDep,
) -> CoachResponse:
    session = crud.get_session(db, session_id)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )
    
    if session.completed_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Session {session_id} is already completed.",
        )

    # 1. Save interaction incrementally
    crud.add_interaction(db, session, payload.interaction)

    # 2. Run LangGraph multi-agent pipeline
    answer = payload.interaction.user_answer or ""
    phase = payload.interaction.phase
    card_question = payload.interaction.card_id  # card_id serves as context

    try:
        from app.agents.graph import compiled_graph
        from langchain_core.messages import HumanMessage

        initial_state = {
            "messages": [HumanMessage(content=answer)],
            "c2pct_phase": phase,
            "user_answer": answer,
            "card_question": card_question or "",
            "selected_cards": [],
            "session_metadata": {
                "session_id": str(session_id),
                "scenario_type": getattr(session, "scenario_type", "worst_case"),
            },
            "route_to": "",
        }

        result = compiled_graph.invoke(initial_state)

        # Extract the last AI message from the result
        messages = result.get("messages", [])
        if messages:
            last_msg = messages[-1]
            feedback = getattr(last_msg, "content", str(last_msg))
        else:
            feedback = "Continuez votre réflexion, vous êtes sur la bonne voie !"

        _coach_logger.info(
            f"LangGraph coach response for session {session_id} "
            f"(routed to: {result.get('route_to', 'unknown')})"
        )

    except Exception as e:
        _coach_logger.error(f"LangGraph pipeline error: {e}. Using fallback.")
        # Fallback to simple rule-based feedback
        word_count = len(answer.split())
        if word_count == 0:
            feedback = "Prenez un moment pour écrire vos réflexions. Même une première idée approximative peut révéler des pistes importantes."
        elif word_count < 10:
            feedback = "Bon début ! Essayez d'approfondir votre raisonnement. Quel aspect du problème mérite plus d'attention ?"
        else:
            feedback = "Bonne réflexion. Comment pourriez-vous appliquer cet apprentissage à un problème similaire ?"

    return CoachResponse(ai_feedback=feedback)


# ─── POST /api/groups ────────────────────────────────────────────────────────

import string
import random
from app.schemas.session import GroupCreateResponse, GroupSummaryResponse
from app.core.redis import redis_manager

def generate_join_code(length=6):
    return ''.join(random.choices(string.ascii_uppercase + string.digits, k=length))

@router.post(
    "/groups",
    response_model=GroupCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Initialize a group session and get a join code",
)
async def create_group_session(db: DbDep) -> GroupCreateResponse:
    session = crud.create_group_session(db)
    join_code = generate_join_code()
    
    # Store join_code -> session_id mapping in Redis (expires in 24 hours)
    if redis_manager._is_connected and redis_manager.redis:
        await redis_manager.redis.setex(f"join_code:{join_code}", 86400, str(session.id))
    
    return GroupCreateResponse(
        group_id=session.id,
        join_code=join_code,
        created_at=session.created_at
    )


# ─── POST /api/groups/join ───────────────────────────────────────────────────

from pydantic import BaseModel
class JoinGroupRequest(BaseModel):
    join_code: str

@router.post("/groups/join", summary="Resolve a join code to a group ID")
async def join_group_session(payload: JoinGroupRequest):
    code = payload.join_code.upper().strip()
    if redis_manager._is_connected and redis_manager.redis:
        session_id = await redis_manager.redis.get(f"join_code:{code}")
        if session_id:
            return {"group_id": session_id}
    raise HTTPException(status_code=404, detail="Invalid or expired join code")


# ─── POST /api/groups/{group_id}/summary ──────────────────────────────────────

@router.post(
    "/groups/{group_id}/summary",
    response_model=GroupSummaryResponse,
    summary="Generate a collective summary via AI for the group session",
)
def summarize_group_session(group_id: uuid.UUID, db: DbDep) -> GroupSummaryResponse:
    session = crud.get_session(db, group_id)
    if not session:
        raise HTTPException(status_code=404, detail="Group session not found")
        
    # Mock AI Synthesis
    feedback = "The group successfully identified the core constraints and proposed a highly resilient architecture. The discussion highlighted excellent synergy."
    
    return GroupSummaryResponse(group_id=group_id, ai_synthesis=feedback)


# ─── GET /api/sessions/{session_id}/results ───────────────────────────────────

@router.get(
    "/sessions/{session_id}/results",
    response_model=SessionResultsResponse,
    status_code=status.HTTP_200_OK,
    summary="Get full session results for the completion page",
)
def get_session_results(session_id: uuid.UUID, db: DbDep) -> SessionResultsResponse:
    from app.db.models import Session as DBSession
    session = db.get(DBSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    raw_sequence = session.card_sequence or []
    interactions: list[CardInteraction] = []
    phase_evals: list[PhaseEvaluation] = []

    for item in raw_sequence:
        if isinstance(item, dict) and item.get("type") == "phase_evaluation":
            try:
                phase_evals.append(PhaseEvaluation(
                    phase=item["phase"],
                    perceived_difficulty=item["perceived_difficulty"],
                ))
            except Exception:
                pass
        else:
            try:
                interactions.append(CardInteraction(**item))
            except Exception:
                pass

    cards_drawn = sum(1 for i in interactions if i.action.value == "drawn")
    cards_skipped = sum(1 for i in interactions if i.action.value == "skipped")
    liked = sum(1 for i in interactions if i.rating.value == "like")

    duration = None
    if session.completed_at and session.created_at:
        duration = round((session.completed_at - session.created_at).total_seconds() / 60, 1)

    return SessionResultsResponse(
        session_id=session.id,
        mode=session.mode,
        created_at=session.created_at,
        completed_at=session.completed_at,
        duration_minutes=duration,
        total_cards=len(interactions),
        cards_drawn=cards_drawn,
        cards_skipped=cards_skipped,
        liked_count=liked,
        pre_confidence=session.pre_confidence,
        post_confidence=session.post_confidence,
        post_satisfaction=session.post_satisfaction,
        post_cognitive_load=session.post_cognitive_load,
        phase_evaluations=phase_evals,
        interactions=interactions,
    )


# ─── POST /api/sessions/{session_id}/audio ─────────────────────────────────────

import os
from fastapi import UploadFile, File
from app.db.models import AudioRecording

AUDIO_UPLOAD_DIR = os.getenv("AUDIO_UPLOAD_DIR", "/tmp/c2pct_audio")

@router.post(
    "/sessions/{session_id}/audio",
    status_code=status.HTTP_201_CREATED,
    summary="Upload an audio recording for a session",
)
async def upload_audio(
    session_id: uuid.UUID,
    file: UploadFile = File(...),
    db: DbDep = None,
):
    from app.db.models import Session as DBSession
    session = db.get(DBSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Save file locally (swap for Supabase Storage upload in production)
    os.makedirs(AUDIO_UPLOAD_DIR, exist_ok=True)
    ext = file.filename.rsplit(".", 1)[-1] if file.filename else "webm"
    filename = f"{session_id}_{uuid.uuid4().hex[:8]}.{ext}"
    file_path = os.path.join(AUDIO_UPLOAD_DIR, filename)

    contents = await file.read()
    with open(file_path, "wb") as f:
        f.write(contents)

    recording = AudioRecording(
        session_id=session_id,
        file_path=file_path,
        duration_seconds=None,
        status="pending",
    )
    db.add(recording)
    db.commit()
    db.refresh(recording)

    return {"recording_id": recording.id, "status": "pending", "file_path": file_path}
