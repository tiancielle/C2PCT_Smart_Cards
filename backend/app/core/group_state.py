"""
Authoritative state for live group sessions.

The server — not the participants' browsers — owns the phase, card, stage,
submissions, votes, shared answer, chat log and who is online. Late joiners
get a snapshot of it on connect.

Storage follows redis_manager: Redis when connected (shared across workers),
in-memory otherwise. With the in-memory store the backend must run a single
worker (see startup.sh).
"""

import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone

from app.core.redis import redis_manager

logger = logging.getLogger(__name__)

PHASE_ORDER = [
    "understand", "decompose", "structure", "transfer_generalize",
    "communicate", "evaluate_improve", "metacognition",
]
CHAT_LIMIT = 200
TTL_SECONDS = 24 * 3600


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
    }


def public_state(state: dict) -> dict:
    """What clients receive (online as a list of user ids)."""
    return {**state, "online": list(state["online"])}


class GroupStateStore:
    def __init__(self) -> None:
        self._local: dict[str, dict] = {}
        self._locks: dict[str, asyncio.Lock] = {}

    def lock(self, session_id: str) -> asyncio.Lock:
        return self._locks.setdefault(session_id, asyncio.Lock())

    async def get(self, session_id: str) -> dict:
        if redis_manager._is_connected and redis_manager.redis:
            try:
                raw = await redis_manager.redis.get(f"group_state:{session_id}")
                return json.loads(raw) if raw else new_state()
            except Exception as e:
                logger.warning(f"Redis read failed for group state, using memory: {e}")
        return self._local.get(session_id) or new_state()

    async def save(self, session_id: str, state: dict) -> None:
        if redis_manager._is_connected and redis_manager.redis:
            try:
                await redis_manager.redis.setex(f"group_state:{session_id}", TTL_SECONDS, json.dumps(state))
                return
            except Exception as e:
                logger.warning(f"Redis write failed for group state, using memory: {e}")
        self._local[session_id] = state

    async def delete(self, session_id: str) -> None:
        if redis_manager._is_connected and redis_manager.redis:
            try:
                await redis_manager.redis.delete(f"group_state:{session_id}")
            except Exception as e:
                logger.warning(f"Redis delete failed for group state: {e}")
        self._local.pop(session_id, None)
        self._locks.pop(session_id, None)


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
