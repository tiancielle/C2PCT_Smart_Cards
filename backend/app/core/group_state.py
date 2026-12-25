"""
Authoritative state for live group sessions.

The server — not the participants' browsers — owns the phase, card, stage,
submissions, votes, shared answer, chat log, presence and the facilitator
messages. Late joiners and reconnecting clients get a snapshot of it.

Every change is written to the group_session_states table (write-through, with
an in-process cache for reads), so a backend restart loses nothing. The backend
runs a single worker (startup.sh): the cache and the per-session locks live in
that process.
"""

import asyncio
import logging
import uuid
from datetime import datetime, timedelta, timezone

import anyio

logger = logging.getLogger(__name__)

PHASE_ORDER = [
    "understand", "decompose", "structure", "transfer_generalize",
    "communicate", "evaluate_improve", "metacognition",
]
CHAT_LIMIT = 200
IDLE_TTL = timedelta(hours=24)   # unfinished sessions idle for longer are dropped at startup


def new_state() -> dict:
    return {
        "current_phase": PHASE_ORDER[0],
        "phase_card_indices": {p: 0 for p in PHASE_ORDER},
        "stage": "answering",          # answering | justifying | voting
        "submitted": [],               # user ids that submitted the current card
        "shared_answer": "",
        "justification": "",
        "voters": [],                  # who was online when voting started
        "votes": {},                   # user id → accept | reject
        "online": {},                  # user id → open connection count
        "completed": False,
        "current_card": None,          # {card_id, question_text, phase}, reported by the host
        "chat": [],
        "history": [],                 # group answer per card, for the AI summary
        "facilitator": {},             # "<phase>:<locale>" → facilitator message (one LLM call per group)
    }


def public_state(state: dict) -> dict:
    """What clients receive (online as a list of user ids)."""
    return {**state, "online": list(state["online"])}


# ─── Database access (sync, run in a worker thread) ──────────────────────────

def _load_state(session_id: str) -> dict | None:
    from app.db.database import get_session_local
    from app.db.models import GroupSessionState

    db = get_session_local()()
    try:
        row = db.get(GroupSessionState, uuid.UUID(session_id))
        return dict(row.state) if row else None
    finally:
        db.close()


def _write_state(session_id: str, state: dict) -> None:
    from app.db.database import get_session_local
    from app.db.models import GroupSessionState

    db = get_session_local()()
    try:
        db.merge(GroupSessionState(
            session_id=uuid.UUID(session_id), state=state, updated_at=datetime.now(timezone.utc),
        ))
        db.commit()
    finally:
        db.close()


def _delete_state(session_id: str) -> None:
    from app.db.database import get_session_local
    from app.db.models import GroupSessionState

    db = get_session_local()()
    try:
        db.query(GroupSessionState).filter(GroupSessionState.session_id == uuid.UUID(session_id)).delete()
        db.commit()
    finally:
        db.close()


def _reset_presence_and_expire() -> tuple[int, int]:
    """After a restart no socket is open: clear presence; drop long-idle states."""
    from app.db.database import get_session_local
    from app.db.models import GroupSessionState

    db = get_session_local()()
    try:
        cutoff = datetime.now(timezone.utc) - IDLE_TTL
        reset = expired = 0
        for row in db.query(GroupSessionState).all():
            updated = row.updated_at if row.updated_at.tzinfo else row.updated_at.replace(tzinfo=timezone.utc)
            if updated < cutoff:
                db.delete(row)
                expired += 1
            elif row.state.get("online"):
                row.state = {**row.state, "online": {}}
                reset += 1
        db.commit()
        return reset, expired
    finally:
        db.close()


class GroupStateStore:
    def __init__(self) -> None:
        self._local: dict[str, dict] = {}       # cache of the persisted states
        self._locks: dict[str, asyncio.Lock] = {}

    def lock(self, session_id: str) -> asyncio.Lock:
        return self._locks.setdefault(session_id, asyncio.Lock())

    async def get(self, session_id: str) -> dict:
        state = self._local.get(session_id)
        if state is None:
            stored = await anyio.to_thread.run_sync(_load_state, session_id)
            # Fill keys added after the state was stored
            state = {**new_state(), **stored} if stored else new_state()
            self._local[session_id] = state
        return state

    async def save(self, session_id: str, state: dict) -> None:
        self._local[session_id] = state
        await anyio.to_thread.run_sync(_write_state, session_id, state)

    async def delete(self, session_id: str) -> None:
        self._local.pop(session_id, None)
        self._locks.pop(session_id, None)
        await anyio.to_thread.run_sync(_delete_state, session_id)

    async def reset_after_restart(self) -> None:
        self._local.clear()
        try:
            reset, expired = await anyio.to_thread.run_sync(_reset_presence_and_expire)
            if reset or expired:
                logger.info(f"Group states: presence cleared for {reset}, {expired} idle state(s) dropped.")
        except Exception as e:  # noqa: BLE001 — e.g. table not migrated yet: do not block startup
            logger.error(f"Could not reset group session states at startup: {e}")


group_state_store = GroupStateStore()


# ─── State transitions ────────────────────────────────────────────────────────

def _record_card(state: dict, outcome: str) -> None:
    """Close the current card. The entry is also saved to the session as a 'group_card' row."""
    phase = state["current_phase"]
    card = state.get("current_card") or {}
    state["history"].append({
        "type": "group_card",
        "phase": phase,
        "card_index": state["phase_card_indices"].get(phase, 0),
        "card_id": card.get("card_id") if card.get("phase") == phase else None,
        "question_text": card.get("question_text") if card.get("phase") == phase else None,
        "answer": state["shared_answer"],
        "justification": state["justification"],
        "outcome": outcome,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })


def _reset_card(state: dict) -> None:
    state.update(submitted=[], shared_answer="", stage="answering", justification="", voters=[], votes={})


def draw_card(state: dict) -> None:
    _record_card(state, "new_card")
    phase = state["current_phase"]
    state["phase_card_indices"][phase] = state["phase_card_indices"].get(phase, 0) + 1
    _reset_card(state)


def next_phase(state: dict, outcome: str) -> None:
    """outcome: vote_accepted | forced_by_teacher | ended_by_host — exported per group card."""
    _record_card(state, outcome)
    idx = PHASE_ORDER.index(state["current_phase"])
    if idx == len(PHASE_ORDER) - 1:
        state["completed"] = True
    else:
        nxt = PHASE_ORDER[idx + 1]
        state["current_phase"] = nxt
        state["phase_card_indices"][nxt] = 0
    _reset_card(state)


def is_last_phase(state: dict) -> bool:
    return state["current_phase"] == PHASE_ORDER[-1]


def add_chat(state: dict, sender_id: str, content: str) -> dict:
    msg = {
        "id": uuid.uuid4().hex[:8],
        "sender_id": sender_id,
        "content": content,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    state["chat"] = (state["chat"] + [msg])[-CHAT_LIMIT:]
    return msg


def resolve_votes(state: dict) -> str | None:
    """
    Once every voter still online has voted: 'accepted' (unanimous) moves to the next
    phase, 'rejected' goes back to justifying. Returns None while votes are pending.
    """
    voters = [v for v in state["voters"] if v in state["online"]] or list(state["online"])
    if not voters or any(v not in state["votes"] for v in voters):
        return None
    if all(state["votes"][v] == "accept" for v in voters):
        next_phase(state, "vote_accepted")
        return "accepted"
    state.update(stage="justifying", votes={})
    return "rejected"
