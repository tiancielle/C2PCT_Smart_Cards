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
from typing import Annotated, Any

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
from app.schemas.ai import (
    CoachRequest, CoachResponse,
    ConversationStartRequest, ConversationStartResponse,
    ConversationReplyRequest, ConversationReplyResponse,
    ConversationHistoryResponse, MessageOut,
)
from app.api.deps import CurrentUser, AdminUser
from app.db.models import AgentConversation

router = APIRouter(prefix="/api", tags=["C2PCT"])

# Type alias for the DB dependency injection
DbDep = Annotated[DBSession, Depends(get_db)]


# ─── POST /api/sessions ────────────────────────────────────────────────────────

from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.core.security import verify_access_token
from app.db.crud_auth import get_user_by_id

_optional_bearer = HTTPBearer(auto_error=False)

def _get_optional_user(db: DbDep, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_optional_bearer)] = None):
    """Returns the authenticated User if a valid Bearer token is present, else None."""
    if credentials is None:
        return None
    payload = verify_access_token(credentials.credentials)
    if payload is None:
        return None
    try:
        user_id = uuid.UUID(payload["sub"])
    except (KeyError, ValueError):
        return None
    return get_user_by_id(db, user_id)

OptionalUser = Annotated[Any, Depends(_get_optional_user)]


@router.post(
    "/sessions",
    response_model=SessionCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Initialize a session",
    description=(
        "Creates a new session. If a valid Bearer token is provided, "
        "the session is linked to the authenticated user for research traceability."
    ),
)
def create_session(
    db: DbDep,
    current_user: OptionalUser = None,
    body: SessionCreateRequest | None = None,
) -> SessionCreateResponse:
    scenario_type = body.scenario_type if body else None
    user_id = current_user.id if current_user else None
    session = crud.create_session(db, scenario_type=scenario_type, user_id=user_id)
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
def get_cards(db: DbDep, discipline: str | None = None) -> CardsGroupedByPhase:
    # Map frontend discipline to DB fos_type
    fos_mapping = {
        "students": "student",
        "teachers": "teacher",
        "researchers": "researcher",
        "instructional designers": "instructional_designer",
        "organisations": "organization",
        "decision makers": "decision_maker",
    }
    db_fos_type = fos_mapping.get(discipline) if discipline else None

    stmt = select(Card).where(
        (Card.fos_type == None) | (Card.fos_type == "generalized") | (Card.fos_type == db_fos_type)
    )
    all_cards = db.scalars(stmt).all()

    # Group by (phase, order_in_phase)
    grouped_raw: dict[tuple[str, int], list[Card]] = {}
    for card in all_cards:
        key = (card.phase, card.order_in_phase)
        if key not in grouped_raw:
            grouped_raw[key] = []
        grouped_raw[key].append(card)

    # Select best card for each group
    selected_cards: list[Card] = []
    for (phase, order), cards in grouped_raw.items():
        # Prefer discipline card
        discipline_card = next((c for c in cards if c.fos_type == db_fos_type), None)
        if discipline_card:
            selected_cards.append(discipline_card)
        else:
            # Fallback to generalized
            generalized_card = next((c for c in cards if c.fos_type == "generalized" or c.fos_type is None), None)
            if generalized_card:
                selected_cards.append(generalized_card)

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

    for card in selected_cards:
        card_out = CardOut.model_validate(card)
        # Resolve the best example for the current discipline
        if card.example:
            card_out.resolved_example = (
                card.example.get(db_fos_type)
                or card.example.get("generalized")
                or next(iter(card.example.values()), None)
            )
        phase_list = phase_map.get(card.phase)
        if phase_list is not None:
            phase_list.append(card_out)


    # Sort by order_in_phase
    for cards_list in phase_map.values():
        cards_list.sort(key=lambda c: c.order_in_phase)

    return grouped


@router.post(
    "/cards",
    response_model=CardOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new card (admin only)",
)
def create_card(card_in: CardCreate, db: DbDep, admin: AdminUser) -> CardOut:
    return crud_card.create_card(db, card_in)


@router.put(
    "/cards/{card_id}",
    response_model=CardOut,
    summary="Update an existing card (admin only)",
)
def update_card(card_id: uuid.UUID, card_in: CardUpdate, db: DbDep, admin: AdminUser) -> CardOut:
    card = crud_card.get_card(db, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    return crud_card.update_card(db, card, card_in)


@router.delete(
    "/cards/{card_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a card (admin only)",
)
def delete_card(card_id: uuid.UUID, db: DbDep, admin: AdminUser):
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


# ─── AGENT ENDPOINTS ─────────────────────────────────────────────────────────

from app.schemas.ai import (
    FacilitatorRequest, FacilitatorResponse,
)
from app.agents.nodes import generate_facilitator_message

@router.post(
    "/sessions/{session_id}/agent/facilitator",
    response_model=FacilitatorResponse,
    status_code=status.HTTP_200_OK,
    summary="Get Facilitator intro for a phase",
)
async def get_facilitator_message(
    session_id: uuid.UUID,
    payload: FacilitatorRequest,
    db: DbDep,
):
    session = crud.get_session(db, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    msg = await generate_facilitator_message(payload.current_phase)
    return FacilitatorResponse(message=msg)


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


# ─────────────────────────────────────────────────────────────────────────────
# Socratic Agent Conversations (Coach + Creativity)
# All routes require authentication (CurrentUser dependency)
# ─────────────────────────────────────────────────────────────────────────────

@router.post(
    "/agent/conversations/start",
    response_model=ConversationStartResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Start a Socratic agent conversation",
    description=(
        "Opens a new multi-turn coaching or creativity conversation. "
        "Returns the conversation_id and the agent's first Socratic question."
    ),
)
async def start_conversation(
    body: ConversationStartRequest,
    current_user: CurrentUser,
    db: DbDep,
):
    from app.agents.nodes import start_agent_conversation

    session_id = uuid.UUID(body.session_id) if body.session_id else None
    conv_id, first_question = await start_agent_conversation(
        db=db,
        user_id=current_user.id,
        agent_type=body.agent_type,
        c2pct_phase=body.c2pct_phase,
        context=body.context,
        session_id=session_id,
    )
    return ConversationStartResponse(conversation_id=conv_id, message=first_question)


@router.post(
    "/agent/conversations/{conversation_id}/reply",
    response_model=ConversationReplyResponse,
    summary="Reply in a Socratic conversation",
    description="Send a user message and receive the agent's next Socratic question.",
)
async def reply_to_conversation(
    conversation_id: uuid.UUID,
    body: ConversationReplyRequest,
    current_user: CurrentUser,
    db: DbDep,
):
    from app.agents.nodes import continue_agent_conversation

    # Verify the conversation belongs to this user
    conv = db.get(AgentConversation, conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if conv.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    if conv.concluded_at is not None:
        raise HTTPException(status_code=400, detail="This conversation has already been concluded.")

    next_question = await continue_agent_conversation(
        db=db,
        conversation_id=conversation_id,
        user_message=body.user_message,
    )
    return ConversationReplyResponse(message=next_question)


@router.post(
    "/agent/conversations/{conversation_id}/conclude",
    status_code=status.HTTP_200_OK,
    summary="Conclude a conversation ('Got it now')",
    description="Mark the conversation as concluded. Called when the user clicks 'Got it now'.",
)
def conclude_conversation(
    conversation_id: uuid.UUID,
    current_user: CurrentUser,
    db: DbDep,
):
    from app.agents.nodes import conclude_agent_conversation

    conv = db.get(AgentConversation, conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if conv.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied.")

    conclude_agent_conversation(db, conversation_id)
    return {"status": "concluded"}


@router.get(
    "/agent/conversations/{conversation_id}",
    response_model=ConversationHistoryResponse,
    summary="Get conversation history",
    description="Retrieve full message history for a conversation.",
)
def get_conversation_history(
    conversation_id: uuid.UUID,
    current_user: CurrentUser,
    db: DbDep,
):
    conv = db.get(AgentConversation, conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if conv.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied.")

    return ConversationHistoryResponse(
        conversation_id=str(conv.id),
        agent_type=conv.agent_type,
        c2pct_phase=conv.c2pct_phase,
        concluded=conv.concluded_at is not None,
        messages=[MessageOut(role=m.role, content=m.content) for m in conv.messages],
    )
