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
from datetime import datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import select

from app.db.database import get_db
from app.db.models import Card, CardPhase, Session, SessionStatus, WorkshopParticipant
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


def _get_authorized_session(db: DbDep, session_id: uuid.UUID, user) -> Session:
    """
    Load a session and check the caller may act on it:
      - workshop (group) session → any member of that workshop
      - personal session         → its owner
      - guest session            → anyone holding the (unguessable) session ID
      - admins                   → every session
    """
    session = db.get(Session, session_id)
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    if user is not None and user.role == "admin":
        return session  # admins can access every session
    if session.workshop_id:
        if user is None or db.get(WorkshopParticipant, (session.workshop_id, user.id)) is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member of this session's workshop.")
    elif session.user_id and (user is None or user.id != session.user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your session.")
    return session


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
    current_user: OptionalUser = None,
) -> CompleteSessionResponse:
    from app.core.tasks import enqueue_task

    session = _get_authorized_session(db, session_id, current_user)

    if session.workshop_id:
        # Group session: members save after every card, so leaving early loses nothing.
        # Each save replaces that member's previous one. The live session (ws_router) marks
        # the session completed and runs the Observer when the group actually finishes.
        uid = str(current_user.id)
        # Row lock: the live session appends group cards to the same column concurrently
        session = db.get(Session, session.id, with_for_update=True, populate_existing=True)
        sequence = [
            item for item in (session.card_sequence or [])
            if not (item.get("user_id") == uid and not item.get("type"))  # this member's previous answers
        ]
        sequence += [{**i.model_dump(mode="json"), "user_id": uid} for i in payload.interactions]
        evaluation = {
            k: getattr(payload, k)
            for k in ("post_confidence", "post_satisfaction", "post_cognitive_load", "transition_reflection")
            if getattr(payload, k) is not None
        }
        if evaluation:
            # Per-member final evaluation (the session-level columns belong to individual sessions)
            sequence = [i for i in sequence if not (i.get("type") == "member_evaluation" and i.get("user_id") == uid)]
            sequence.append({
                "type": "member_evaluation", "user_id": uid,
                "timestamp": datetime.now(timezone.utc).isoformat(), **evaluation,
            })
        session.card_sequence = sequence
        db.commit()
        return CompleteSessionResponse(
            session_id=session.id,
            completed_at=session.completed_at,
            interaction_count=len(payload.interactions),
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

    # Extract cognitive indicators in the worker process (LLM calls are slow);
    # committed together with the session so the task is never lost.
    enqueue_task(db, "observer", {"session_id": str(completed.id)})
    db.commit()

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
    current_user: OptionalUser = None,
):
    _get_authorized_session(db, session_id, current_user)

    msg = await generate_facilitator_message(payload.current_phase, payload.locale)
    return FacilitatorResponse(message=msg)


from app.schemas.session import GroupSummaryResponse


# ─── POST /api/groups/{group_id}/summary ──────────────────────────────────────

def _saved_summary(session: Session) -> str | None:
    return next((i.get("text") for i in (session.card_sequence or []) if i.get("type") == "group_summary"), None)


@router.get(
    "/groups/{group_id}/summary",
    response_model=GroupSummaryResponse,
    summary="Read the saved collective summary of a group session",
)
def get_group_summary(group_id: uuid.UUID, db: DbDep, current_user: OptionalUser = None) -> GroupSummaryResponse:
    session = _get_authorized_session(db, group_id, current_user)
    return GroupSummaryResponse(group_id=group_id, ai_synthesis=_saved_summary(session))


@router.post(
    "/groups/{group_id}/summary",
    response_model=GroupSummaryResponse,
    summary="Generate and save the collective summary (session host only)",
)
async def summarize_group_session(
    group_id: uuid.UUID, db: DbDep, current_user: OptionalUser = None, locale: str = "en"
) -> GroupSummaryResponse:
    from app.agents.nodes import generate_group_summary
    from app.core.group_state import group_state_store
    from app.db.models import Workshop

    session = _get_authorized_session(db, group_id, current_user)
    workshop = db.get(Workshop, session.workshop_id) if session.workshop_id else None
    if workshop is None or (workshop.admin_id != current_user.id and current_user.role != "admin"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the session host or an admin can create the synthesis.")

    # Saved group answers, plus the card still open if the session is live
    history = [i for i in (session.card_sequence or []) if i.get("type") == "group_card"]
    live = await group_state_store.get(str(group_id))
    history.append({"phase": live["current_phase"], "answer": live["shared_answer"], "justification": live["justification"]})
    text = await generate_group_summary(history, locale)

    session = db.get(Session, group_id, with_for_update=True, populate_existing=True)
    session.card_sequence = [i for i in (session.card_sequence or []) if i.get("type") != "group_summary"] + [{
        "type": "group_summary", "text": text, "locale": locale,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }]
    db.commit()
    return GroupSummaryResponse(group_id=group_id, ai_synthesis=text)


# ─── GET /api/sessions/{session_id}/results ───────────────────────────────────

@router.get(
    "/sessions/{session_id}/results",
    response_model=SessionResultsResponse,
    status_code=status.HTTP_200_OK,
    summary="Get full session results for the completion page",
)
def get_session_results(
    session_id: uuid.UUID, db: DbDep, current_user: OptionalUser = None
) -> SessionResultsResponse:
    session = _get_authorized_session(db, session_id, current_user)

    raw_sequence = session.card_sequence or []
    group_answers: list[dict] = []
    evaluation: dict = {}
    if session.workshop_id:
        # Group session: each member sees their own answers + the group's
        group_answers = [
            {k: i.get(k) for k in ("phase", "question_text", "answer", "justification", "outcome")}
            for i in raw_sequence if i.get("type") == "group_card"
        ]
        uid = str(current_user.id)
        evaluation = next(
            (i for i in raw_sequence if i.get("type") == "member_evaluation" and i.get("user_id") == uid), {}
        )
        raw_sequence = [i for i in raw_sequence if i.get("user_id") == uid and not i.get("type")]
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
        pre_confidence=None if session.workshop_id else session.pre_confidence,
        post_confidence=evaluation.get("post_confidence") if session.workshop_id else session.post_confidence,
        post_satisfaction=evaluation.get("post_satisfaction") if session.workshop_id else session.post_satisfaction,
        post_cognitive_load=evaluation.get("post_cognitive_load") if session.workshop_id else session.post_cognitive_load,
        phase_evaluations=phase_evals,
        interactions=interactions,
        group_answers=group_answers,
        group_summary=_saved_summary(session) if session.workshop_id else None,
    )


# ─── POST /api/sessions/{session_id}/audio ─────────────────────────────────────

import os
from fastapi import UploadFile, File
from app.db.models import AudioRecording

from app.core.config import settings

# File extension per accepted MIME type (never taken from the client's file name)
AUDIO_EXTENSIONS = {
    "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3",
    "audio/mp4": "m4a", "audio/wav": "wav", "audio/x-wav": "wav",
}
AUDIO_CHUNK_BYTES = 1024 * 1024


@router.post(
    "/sessions/{session_id}/audio",
    status_code=status.HTTP_201_CREATED,
    summary="Upload an audio recording for a session",
)
async def upload_audio(
    session_id: uuid.UUID,
    db: DbDep,
    current_user: OptionalUser = None,
    file: UploadFile = File(...),
):
    _get_authorized_session(db, session_id, current_user)

    # "audio/webm;codecs=opus" → "audio/webm"
    content_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    if content_type not in settings.AUDIO_ALLOWED_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported audio type {content_type or '(none)'}. Allowed: {', '.join(sorted(settings.AUDIO_ALLOWED_TYPES))}.",
        )
    too_large = HTTPException(
        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        detail=f"Audio file too large (max {settings.AUDIO_MAX_BYTES // (1024 * 1024)} MB).",
    )
    if file.size is not None and file.size > settings.AUDIO_MAX_BYTES:
        raise too_large

    # Persistent folder on disk (AUDIO_STORAGE_DIR); copied in chunks so a large file is never held in memory
    os.makedirs(settings.AUDIO_STORAGE_DIR, exist_ok=True)
    ext = AUDIO_EXTENSIONS.get(content_type, "bin")
    filename = f"{session_id}_{uuid.uuid4().hex[:8]}.{ext}"
    file_path = os.path.join(settings.AUDIO_STORAGE_DIR, filename)

    written = 0
    try:
        with open(file_path, "wb") as f:
            while chunk := await file.read(AUDIO_CHUNK_BYTES):
                written += len(chunk)
                if written > settings.AUDIO_MAX_BYTES:
                    raise too_large
                f.write(chunk)
    except HTTPException:
        os.remove(file_path)
        raise

    recording = AudioRecording(
        session_id=session_id,
        file_path=file_path,
        duration_seconds=None,
        status="pending",
    )
    db.add(recording)
    db.commit()
    db.refresh(recording)

    # Only the generated file name goes back to the browser, never the server path.
    return {"recording_id": recording.id, "status": "pending", "filename": filename}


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
