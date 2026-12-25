"""Lot 3: group-session state in the database, reconnection, one facilitator call per group."""

import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import anyio

from app.core.group_state import group_state_store, new_state
from app.db.models import GroupSessionState
from tests.test_group_ws import _connect, _state_where, _until, fresh_state, room  # noqa: F401 — fixtures


def _stored(db, session_id: str) -> dict | None:
    db.rollback()  # end the test session's transaction so it sees the server's latest writes
    row = db.get(GroupSessionState, uuid.UUID(session_id), populate_existing=True)
    return row.state if row else None


def _simulate_restart() -> None:
    """What a backend restart does: memory is gone, startup clears presence."""
    group_state_store._local.clear()
    anyio.run(group_state_store.reset_after_restart)


# ── State in the database ─────────────────────────────────────────────────────

def test_every_change_is_written_to_the_database(client, room, db):
    ws_t, t, _ = _connect(client, room, "t")
    t.send_json({"action": "chat", "content": "hello"})
    _until(t, "chat")
    t.send_json({"action": "draw_card"})
    _state_where(t, lambda s: s["phase_card_indices"]["understand"] == 1)
    t.send_json({"action": "update_justification", "text": "because"})
    _until(t, "update_justification")

    stored = _stored(db, room["s"])
    assert stored["phase_card_indices"]["understand"] == 1
    assert [m["content"] for m in stored["chat"]] == ["hello"]
    assert stored["justification"] == "because"
    assert stored["online"] == {str(room["users"]["t"].id): 1}
    ws_t.__exit__(None, None, None)


def test_a_backend_restart_loses_nothing(client, room, db):
    ws_t, t, _ = _connect(client, room, "t")
    ws_a, a, _ = _connect(client, room, "a")
    t.send_json({"action": "draw_card"})
    _state_where(t, lambda s: s["phase_card_indices"]["understand"] == 1)
    t.send_json({"action": "start_voting"})
    a.send_json({"action": "submit_vote", "vote": "accept"})
    _state_where(t, lambda s: s["votes"].get(str(room["users"]["a"].id)) == "accept")
    t.send_json({"action": "chat", "content": "before restart"})
    _until(t, "chat")

    _simulate_restart()  # sockets are still open in the test client, but the server forgot them

    # Presence is cleared, everything else is kept
    stored = _stored(db, room["s"])
    assert stored["online"] == {}
    assert stored["stage"] == "voting"
    assert stored["votes"] == {str(room["users"]["a"].id): "accept"}

    ws_b, b, snap = _connect(client, room, "b")  # first client back after the restart
    assert snap["state"]["phase_card_indices"]["understand"] == 1
    assert snap["state"]["stage"] == "voting"
    assert [m["content"] for m in snap["chat"]] == ["before restart"]
    assert snap["state"]["online"] == [str(room["users"]["b"].id)]
    for ws in (ws_b, ws_a, ws_t):
        ws.__exit__(None, None, None)


def test_idle_states_are_dropped_at_startup(client, room, db):
    db.add(GroupSessionState(
        session_id=uuid.UUID(room["s"]), state={**new_state(), "online": {"x": 1}},
        updated_at=datetime.now(timezone.utc) - timedelta(hours=25),
    ))
    db.commit()
    _simulate_restart()
    assert _stored(db, room["s"]) is None


def test_finished_and_empty_session_state_is_deleted(client, room, db, monkeypatch):
    monkeypatch.setattr("app.api.ws_router.OBSERVER_GRACE_SECONDS", 0)
    ws_t, t, _ = _connect(client, room, "t")
    for _ in range(7):
        t.send_json({"action": "next_phase", "force": True})
        _until(t, "next_phase")
    _state_where(t, lambda s: s["completed"])
    ws_t.__exit__(None, None, None)
    for _ in range(50):
        if _stored(db, room["s"]) is None:
            break
        __import__("time").sleep(0.05)
    assert _stored(db, room["s"]) is None


# ── Reconnection ──────────────────────────────────────────────────────────────

def test_reconnecting_member_gets_the_current_state(client, room):
    ws_t, t, _ = _connect(client, room, "t")
    ws_a, a, _ = _connect(client, room, "a")
    a_id = str(room["users"]["a"].id)

    ws_a.__exit__(None, None, None)  # connection drops
    _state_where(t, lambda s: a_id not in s["online"])
    t.send_json({"action": "draw_card"})
    t.send_json({"action": "update_justification", "text": "while a was away"})
    _until(t, "update_justification")

    ws_a, a, snap = _connect(client, room, "a")  # automatic reconnection
    assert snap["state"]["phase_card_indices"]["understand"] == 1
    assert snap["state"]["justification"] == "while a was away"
    assert a_id in snap["state"]["online"]
    ws_a.__exit__(None, None, None)
    ws_t.__exit__(None, None, None)


def test_two_tabs_then_one_drops_keeps_the_member_online(client, room):
    ws_t, t, _ = _connect(client, room, "t")
    ws_a1, a1, _ = _connect(client, room, "a")
    ws_a2, a2, _ = _connect(client, room, "a")
    a_id = str(room["users"]["a"].id)
    ws_a1.__exit__(None, None, None)
    state = anyio.run(group_state_store.get, room["s"])
    assert state["online"][a_id] == 1
    ws_a2.__exit__(None, None, None)
    ws_t.__exit__(None, None, None)


# ── Facilitator: once per group ───────────────────────────────────────────────

def _count_facilitator_calls(monkeypatch, fail_first: bool = False):
    calls = []

    async def fake(phase, locale="en"):
        calls.append((phase, locale))
        await asyncio.sleep(0.2)  # two members asking at the same time overlap here
        if fail_first and len(calls) == 1:
            raise RuntimeError("LLM down")
        return f"Welcome to {phase} ({locale})"

    monkeypatch.setattr("app.agents.nodes.generate_facilitator_message", fake)
    return calls


def test_facilitator_is_called_once_and_broadcast_to_every_member(client, room, monkeypatch):
    calls = _count_facilitator_calls(monkeypatch)
    ws_t, t, _ = _connect(client, room, "t")
    ws_a, a, _ = _connect(client, room, "a")

    t.send_json({"action": "request_facilitator", "locale": "fr"})
    a.send_json({"action": "request_facilitator", "locale": "fr"})  # same phase, same moment

    msg_t = _until(t, "facilitator")
    msg_a = _until(a, "facilitator")
    assert msg_t["message"] == msg_a["message"] == "Welcome to understand (fr)"
    assert calls == [("understand", "fr")]

    # Later request (e.g. after a reconnect): stored message, no new LLM call
    ws_b, b, snap = _connect(client, room, "b")
    assert snap["state"]["facilitator"] == {"understand:fr": "Welcome to understand (fr)"}
    b.send_json({"action": "request_facilitator", "locale": "fr"})
    assert _until(b, "facilitator")["message"] == "Welcome to understand (fr)"
    assert calls == [("understand", "fr")]
    for ws in (ws_b, ws_a, ws_t):
        ws.__exit__(None, None, None)


def test_facilitator_runs_again_for_the_next_phase_and_per_language(client, room, monkeypatch):
    calls = _count_facilitator_calls(monkeypatch)
    ws_t, t, _ = _connect(client, room, "t")
    t.send_json({"action": "request_facilitator", "locale": "fr"})
    _until(t, "facilitator")
    t.send_json({"action": "request_facilitator", "locale": "es"})  # a member using another language
    _until(t, "facilitator", lambda m: m["locale"] == "es")
    t.send_json({"action": "next_phase", "force": True})
    _until(t, "next_phase")
    t.send_json({"action": "request_facilitator", "locale": "fr"})
    _until(t, "facilitator", lambda m: m["phase"] == "decompose")
    assert calls == [("understand", "fr"), ("understand", "es"), ("decompose", "fr")]
    ws_t.__exit__(None, None, None)


def test_facilitator_failure_is_broadcast_and_retried_on_the_next_request(client, room, monkeypatch):
    calls = _count_facilitator_calls(monkeypatch, fail_first=True)
    ws_t, t, _ = _connect(client, room, "t")
    t.send_json({"action": "request_facilitator", "locale": "en"})
    assert _until(t, "facilitator")["message"] is None  # clients show their fallback text
    t.send_json({"action": "request_facilitator", "locale": "en"})
    assert _until(t, "facilitator")["message"] == "Welcome to understand (en)"
    assert len(calls) == 2
    ws_t.__exit__(None, None, None)


def test_unknown_locale_falls_back_to_english(client, room, monkeypatch):
    calls = _count_facilitator_calls(monkeypatch)
    ws_t, t, _ = _connect(client, room, "t")
    t.send_json({"action": "request_facilitator", "locale": "xx<script>"})
    assert _until(t, "facilitator")["locale"] == "en"
    assert calls == [("understand", "en")]
    ws_t.__exit__(None, None, None)
