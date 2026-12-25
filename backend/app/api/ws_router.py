import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone
from urllib.parse import unquote

import anyio
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query

from app.core import group_state as gs
from app.core.group_state import group_state_store, public_state
from app.core.security import verify_access_token
from app.core.ws_manager import ws_manager
from app.db.database import get_session_local
from app.db.models import Session, SessionParticipants, SessionStatus, User, Workshop, WorkshopParticipant
from sqlalchemy.exc import IntegrityError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ws", tags=["WebSockets"])

AUTH_TIMEOUT_SECONDS = 10
# Members save their last card right after the final broadcast; give those saves time to land
OBSERVER_GRACE_SECONDS = 30
LOCALES = ("en", "fr", "es", "ar")

# Facilitator generations in progress ("<session>:<phase>:<locale>"): a second request for the
# same key while the LLM is answering is ignored, its result is broadcast to everyone anyway.
_facilitator_inflight: set[str] = set()
_background: set[asyncio.Task] = set()


async def _read_token(websocket: WebSocket, token: str | None) -> str | None:
    """The token comes in the first message ({"action": "auth", "token": ...}) so it stays out of URLs/logs.
    ?token= is still accepted for older clients."""
    if token:
        return unquote(token)
    try:
        first = json.loads(await asyncio.wait_for(websocket.receive_text(), AUTH_TIMEOUT_SECONDS))
        return first.get("token") if first.get("action") == "auth" else None
    except Exception:
        return None


def _authorize(user_id: str, workshop_id: str, session_id: str | None) -> dict | None:
    """Membership checks in a short-lived DB session (not held for the socket's lifetime)."""
    try:
        workshop_uuid, user_uuid = uuid.UUID(workshop_id), uuid.UUID(user_id)
        session_uuid = uuid.UUID(session_id) if session_id else None
    except ValueError:
        return None
    db = get_session_local()()
    try:
        workshop = db.get(Workshop, workshop_uuid)
        user = db.get(User, user_uuid)
        if not workshop or not user or db.get(WorkshopParticipant, (workshop_uuid, user_uuid)) is None:
            return None
        if session_uuid:
            session = db.get(Session, session_uuid)
            if not session or session.workshop_id != workshop_uuid:
                return None
            # Attendance record (when each member joined) for research
            if db.get(SessionParticipants, (session_uuid, user_uuid)) is None:
                db.add(SessionParticipants(session_id=session_uuid, user_id=user_uuid))
                try:
                    db.commit()
                except IntegrityError:
                    db.rollback()  # another tab recorded it at the same moment
        is_host = workshop.admin_id == user_uuid
        return {"is_host": is_host, "can_force": is_host and user.role in ("teacher", "admin")}
    finally:
        db.close()


@router.websocket("/workshops/{workshop_id}")
async def workshop_websocket_endpoint(
    websocket: WebSocket,
    workshop_id: str,
    session_id: str | None = Query(None),
    token: str | None = Query(None),
):
    await websocket.accept()

    payload = verify_access_token(await _read_token(websocket, token) or "")
    user_id = payload.get("sub") if payload else None
    # Sync DB work off the event loop, so other live sessions don't stall meanwhile
    access = await anyio.to_thread.run_sync(_authorize, user_id, workshop_id, session_id) if user_id else None
    if not access:
        await websocket.close(code=1008)
        return

    if session_id:
        await _run_session(websocket, workshop_id, session_id, user_id, access)
    else:
        await _run_legacy_relay(websocket, workshop_id, user_id)


# ─── Server-authoritative group session ───────────────────────────────────────

def _mark_completed(session_id: str) -> None:
    """Close the session and queue one Observer run (worker), in the same transaction."""
    from app.core.tasks import enqueue_task

    db = get_session_local()()
    try:
        session = db.get(Session, uuid.UUID(session_id))
        if session and session.status != SessionStatus.COMPLETED.value:
            session.status = SessionStatus.COMPLETED.value
            session.completed_at = datetime.now(timezone.utc)
            enqueue_task(db, "observer", {"session_id": session_id}, delay_seconds=OBSERVER_GRACE_SECONDS)
            db.commit()
    finally:
        db.close()


def _persist_group_card(session_id: str, entry: dict) -> None:
    db = get_session_local()()
    try:
        # Row lock: members save to the same JSON column concurrently (router.complete_session)
        session = db.get(Session, uuid.UUID(session_id), with_for_update=True)
        if session:
            session.card_sequence = list(session.card_sequence or []) + [entry]
            db.commit()
    finally:
        db.close()


async def _after_transition(session_id: str) -> None:
    """A card was closed: save the group's answer, and close the session if that was the end."""
    state = await group_state_store.get(session_id)
    if state["history"]:
        await anyio.to_thread.run_sync(_persist_group_card, session_id, state["history"][-1])
    if state["completed"]:
        await _finish_session(session_id)


async def _finish_session(session_id: str) -> None:
    """The group finished: close the session; the worker analyses everyone's answers once."""
    await anyio.to_thread.run_sync(_mark_completed, session_id)


async def _update(session_id: str, mutate):
    """Apply mutate(state) under the session lock. Returns mutate's result, or the state if it returned None."""
    async with group_state_store.lock(session_id):
        state = await group_state_store.get(session_id)
        result = mutate(state)
        await group_state_store.save(session_id, state)
    return state if result is None else result


async def _broadcast_state(session_id: str, state: dict) -> None:
    await ws_manager.broadcast(session_id, {"action": "state", "state": _client_state(state)})


def _client_state(state: dict) -> dict:
    s = public_state(state)
    s.pop("chat", None)
    s.pop("history", None)
    return s


async def _run_session(websocket: WebSocket, workshop_id: str, session_id: str, user_id: str, access: dict):
    await ws_manager.connect(websocket, session_id, user_id, workshop_id)

    def join(state):
        state["online"][user_id] = state["online"].get(user_id, 0) + 1
    state = await _update(session_id, join)
    # Late joiners: full snapshot including the chat history
    await websocket.send_text(json.dumps({"action": "snapshot", "state": _client_state(state), "chat": state["chat"]}))
    await _broadcast_state(session_id, state)

    try:
        while True:
            try:
                data = json.loads(await websocket.receive_text())
            except json.JSONDecodeError:
                continue
            await _handle_action(session_id, user_id, access, data)
    except WebSocketDisconnect:
        pass
    finally:
        # Shielded: the socket task may be cancelled once the client is gone, but presence
        # and the persisted state must still be updated.
        with anyio.CancelScope(shield=True):
            ws_manager.disconnect(websocket, session_id)

            vote_result = {}

            def leave(state):
                # Only "left" once the user's last tab closes
                count = state["online"].get(user_id, 0) - 1
                if count > 0:
                    state["online"][user_id] = count
                else:
                    state["online"].pop(user_id, None)
                # Someone leaving mid-vote may complete it
                if state["stage"] == "voting":
                    vote_result["result"] = gs.resolve_votes(state)
            state = await _update(session_id, leave)
            await _after_vote(session_id, vote_result.get("result"))
            if state["completed"] and not state["online"]:
                await group_state_store.delete(session_id)  # finished and empty: free the memory
            else:
                await _broadcast_state(session_id, state)


async def _after_vote(session_id: str, result: str | None) -> None:
    if result == "accepted":
        await ws_manager.broadcast(session_id, {"action": "next_phase"})
        await _after_transition(session_id)
    elif result == "rejected":
        await ws_manager.broadcast(session_id, {"action": "reject_justification"})


async def _handle_action(session_id: str, user_id: str, access: dict, data: dict) -> None:
    action = data.get("action")
    is_host = access["is_host"]

    if action == "chat":
        content = str(data.get("content", ""))[:2000]
        msg = await _update(session_id, lambda s: gs.add_chat(s, user_id, content))
        await ws_manager.broadcast(session_id, {"action": "chat", **msg})

    elif action == "update_answer":
        answer = str(data.get("answer", ""))
        await _update(session_id, lambda s: s.update(shared_answer=answer))
        await ws_manager.broadcast(session_id, {"action": "update_answer", "answer": answer, "sender_id": user_id})

    elif action == "update_justification" and is_host:
        text = str(data.get("text", ""))
        await _update(session_id, lambda s: s.update(justification=text))
        await ws_manager.broadcast(session_id, {"action": "update_justification", "text": text, "sender_id": user_id})

    elif action == "submit_answer":
        def submit(s):
            if user_id not in s["submitted"]:
                s["submitted"].append(user_id)
        await _broadcast_state(session_id, await _update(session_id, submit))

    elif action == "set_card" and is_host:
        # The host's screen defines which card the group is answering (for the research record)
        card = {k: str(data.get(k, ""))[:2000] for k in ("card_id", "question_text", "phase")}
        await _update(session_id, lambda s: s.update(current_card=card))

    elif action == "draw_card" and is_host:
        state = await _update(session_id, gs.draw_card)
        await ws_manager.broadcast(session_id, {"action": "draw_card"})
        await _after_transition(session_id)
        await _broadcast_state(session_id, state)

    elif action == "next_phase" and is_host:
        # Normally a phase ends through a unanimous vote; the host may end the last phase,
        # and a teacher/admin host may force it ("sets the pace").
        def advance(s):
            if data.get("force") and access["can_force"]:
                gs.next_phase(s, "forced_by_teacher")
            elif gs.is_last_phase(s):
                gs.next_phase(s, "ended_by_host")
            else:
                return False
            return True
        if await _update(session_id, advance) is True:
            await ws_manager.broadcast(session_id, {"action": "next_phase"})
            await _after_transition(session_id)
            await _broadcast_state(session_id, await group_state_store.get(session_id))

    elif action == "start_justification" and is_host:
        await _broadcast_state(session_id, await _update(session_id, lambda s: s.update(stage="justifying")))

    elif action == "start_voting" and is_host:
        def start(s):
            s.update(stage="voting", voters=list(s["online"]), votes={})
        await _broadcast_state(session_id, await _update(session_id, start))

    elif action == "submit_vote" and data.get("vote") in ("accept", "reject"):
        def vote(s):
            if s["stage"] != "voting":
                return False
            s["votes"][user_id] = data["vote"]
            return gs.resolve_votes(s) or False
        result = await _update(session_id, vote)
        await _after_vote(session_id, result or None)
        await _broadcast_state(session_id, await group_state_store.get(session_id))

    elif action == "request_facilitator":
        locale = data.get("locale") if data.get("locale") in LOCALES else "en"
        await _request_facilitator(session_id, locale)

    elif action == "report_progress":
        await ws_manager.broadcast(session_id, {**data, "sender_id": user_id})


# ─── Facilitator: one message per group and phase (per language) ─────────────

async def _request_facilitator(session_id: str, locale: str) -> None:
    """
    Members ask for the facilitator message when a phase starts (and after a reconnect).
    The message is generated once for the group, stored in the session state, and broadcast
    to every member. Concurrent requests are deduplicated; later ones get the stored message.
    """
    state = await group_state_store.get(session_id)
    phase = state["current_phase"]
    key = f"{phase}:{locale}"
    cached = state["facilitator"].get(key)
    if cached is not None:
        await _broadcast_facilitator(session_id, phase, locale, cached)
        return

    flight = f"{session_id}:{key}"
    if flight in _facilitator_inflight:
        return
    _facilitator_inflight.add(flight)  # set before any await: no second call can slip in
    task = asyncio.create_task(_generate_facilitator(session_id, phase, locale, flight))
    _background.add(task)
    task.add_done_callback(_background.discard)


async def _generate_facilitator(session_id: str, phase: str, locale: str, flight: str) -> None:
    from app.agents.nodes import generate_facilitator_message

    try:
        try:
            message = await generate_facilitator_message(phase, locale)
        except Exception as e:  # noqa: BLE001 — clients show their own fallback text
            logger.error(f"Group facilitator failed for session {session_id}, phase {phase}: {e}")
            await _broadcast_facilitator(session_id, phase, locale, None)
            return
        await _update(session_id, lambda s: s["facilitator"].__setitem__(f"{phase}:{locale}", message))
        await _broadcast_facilitator(session_id, phase, locale, message)
    finally:
        _facilitator_inflight.discard(flight)


async def _broadcast_facilitator(session_id: str, phase: str, locale: str, message: str | None) -> None:
    await ws_manager.broadcast(
        session_id, {"action": "facilitator", "phase": phase, "locale": locale, "message": message},
    )


# ─── Legacy relay (clients without session_id) ────────────────────────────────

async def _run_legacy_relay(websocket: WebSocket, workshop_id: str, user_id: str):
    await ws_manager.connect(websocket, workshop_id, user_id, workshop_id)
    await ws_manager.broadcast(workshop_id, {"type": "system", "action": "user_joined", "client_id": user_id, "group_id": workshop_id})
    try:
        while True:
            data_str = await websocket.receive_text()
            try:
                data = json.loads(data_str)
                data["sender_id"] = user_id
                await ws_manager.broadcast(workshop_id, data)
            except json.JSONDecodeError:
                logger.warning(f"Invalid JSON received from {user_id}: {data_str}")
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, workshop_id)
        await ws_manager.broadcast(workshop_id, {"type": "system", "action": "user_left", "client_id": user_id, "group_id": workshop_id})
