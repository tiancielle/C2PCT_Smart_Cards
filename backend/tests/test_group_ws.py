"""
Live group sessions: server-held state, late joiners, host-only actions, voting, kicks.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession
from starlette.websockets import WebSocketDisconnect

from app.core.group_state import group_state_store
from app.db.models import Session, SessionParticipants, TeacherStudent, Workshop, WorkshopParticipant
from tests.test_admin_users import _auth, _make_user


@pytest.fixture(autouse=True)
def fresh_state():
    group_state_store._local.clear()
    yield
    group_state_store._local.clear()


@pytest.fixture
def room(client: TestClient, db: DBSession):
    teacher = _make_user(db, "t@example.com", role="teacher")
    a = _make_user(db, "a@example.com")
    b = _make_user(db, "b@example.com")
    w = Workshop(nom="W", admin_id=teacher.id)
    db.add(w)
    db.flush()
    db.add_all([WorkshopParticipant(workshop_id=w.id, user_id=u.id) for u in (teacher, a, b)])
    s = Session(user_id=teacher.id, workshop_id=w.id, mode="group")
    db.add(s)
    db.commit()
    tokens = {
        name: _auth(client, u.email)["Authorization"].split()[1]
        for name, u in (("t", teacher), ("a", a), ("b", b))
    }
    return {"w": str(w.id), "s": str(s.id), "tokens": tokens, "users": {"t": teacher, "a": a, "b": b}}


def _connect(client, room, who):
    ws = client.websocket_connect(f"/api/ws/workshops/{room['w']}?session_id={room['s']}")
    conn = ws.__enter__()
    conn.send_json({"action": "auth", "token": room["tokens"][who]})
    snapshot = conn.receive_json()
    assert snapshot["action"] == "snapshot"
    return ws, conn, snapshot


def _until(conn, action, pred=lambda m: True):
    while True:
        msg = conn.receive_json()
        if msg.get("action") == action and pred(msg):
            return msg


def _state_where(conn, pred):
    return _until(conn, "state", lambda m: pred(m["state"]))["state"]


def test_late_joiner_gets_phase_and_chat(client, room, db):
    ws_t, t, _ = _connect(client, room, "t")
    t.send_json({"action": "chat", "content": "hello"})
    _until(t, "chat")
    t.send_json({"action": "draw_card"})
    _state_where(t, lambda s: s["phase_card_indices"]["understand"] == 1)

    ws_a, a, snap = _connect(client, room, "a")
    assert snap["state"]["phase_card_indices"]["understand"] == 1
    assert [m["content"] for m in snap["chat"]] == ["hello"]
    assert db.query(SessionParticipants).count() == 2  # attendance recorded
    ws_a.__exit__(None, None, None)
    ws_t.__exit__(None, None, None)


def test_students_cannot_run_host_actions(client, room):
    ws_t, t, _ = _connect(client, room, "t")
    ws_a, a, _ = _connect(client, room, "a")
    a.send_json({"action": "draw_card"})
    a.send_json({"action": "next_phase", "force": True})
    a.send_json({"action": "chat", "content": "sync"})
    _until(a, "chat")
    state = __import__("anyio").run(group_state_store.get, room["s"])
    assert state["phase_card_indices"]["understand"] == 0 and state["current_phase"] == "understand"
    ws_a.__exit__(None, None, None)
    ws_t.__exit__(None, None, None)


def test_vote_counts_only_people_present_and_advances(client, room):
    ws_t, t, _ = _connect(client, room, "t")
    ws_a, a, _ = _connect(client, room, "a")  # b never joins
    t.send_json({"action": "start_justification"})
    t.send_json({"action": "start_voting"})
    _state_where(t, lambda s: s["stage"] == "voting")
    t.send_json({"action": "submit_vote", "vote": "accept"})
    a.send_json({"action": "submit_vote", "vote": "accept"})
    state = _state_where(t, lambda s: s["current_phase"] == "decompose")
    assert state["stage"] == "answering"
    ws_a.__exit__(None, None, None)
    ws_t.__exit__(None, None, None)


def test_rejected_vote_returns_to_justifying(client, room):
    ws_t, t, _ = _connect(client, room, "t")
    ws_a, a, _ = _connect(client, room, "a")
    t.send_json({"action": "start_voting"})
    _state_where(t, lambda s: s["stage"] == "voting")
    t.send_json({"action": "submit_vote", "vote": "accept"})
    a.send_json({"action": "submit_vote", "vote": "reject"})
    _until(t, "reject_justification")
    assert _state_where(t, lambda s: s["stage"] == "justifying")["current_phase"] == "understand"
    ws_a.__exit__(None, None, None)
    ws_t.__exit__(None, None, None)


def test_teacher_can_force_next_phase(client, room):
    ws_t, t, _ = _connect(client, room, "t")
    t.send_json({"action": "next_phase"})  # not forced, not last phase → ignored
    t.send_json({"action": "next_phase", "force": True})
    _until(t, "next_phase")
    assert _state_where(t, lambda s: s["current_phase"] == "decompose")
    ws_t.__exit__(None, None, None)


def test_two_tabs_count_once(client, room):
    ws_t, t, _ = _connect(client, room, "t")
    ws_a1, a1, _ = _connect(client, room, "a")
    ws_a2, a2, _ = _connect(client, room, "a")
    _state_where(t, lambda s: len(s["online"]) == 2)
    ws_a1.__exit__(None, None, None)
    t.send_json({"action": "chat", "content": "still here?"})
    _until(t, "chat")
    state = __import__("anyio").run(group_state_store.get, room["s"])
    assert str(room["users"]["a"].id) in state["online"]
    ws_a2.__exit__(None, None, None)
    ws_t.__exit__(None, None, None)


def test_bad_token_is_rejected(client, room):
    with client.websocket_connect(f"/api/ws/workshops/{room['w']}?session_id={room['s']}") as conn:
        conn.send_json({"action": "auth", "token": "nope"})
        with pytest.raises(WebSocketDisconnect):
            conn.receive_json()


def test_removing_student_kicks_them(client, room, db, monkeypatch):
    teacher, a = room["users"]["t"], room["users"]["a"]
    db.add(TeacherStudent(teacher_id=teacher.id, student_id=a.id, status="accepted"))
    db.commit()
    kicked = []

    async def fake_kick(user_id, workshop_ids):
        kicked.append((user_id, workshop_ids))
    monkeypatch.setattr("app.api.teacher_router.ws_manager.kick", fake_kick)

    res = client.delete(f"/api/teacher/students/{a.id}", headers={"Authorization": f"Bearer {room['tokens']['t']}"})
    assert res.status_code == 204
    assert kicked == [(str(a.id), [room["w"]])]


def test_kick_closes_only_matching_sockets():
    import anyio
    from app.core.ws_manager import ConnectionManager

    class FakeWS:
        closed = False
        async def close(self, code=1000):
            self.closed = True

    mgr = ConnectionManager()
    target, same_user_other_ws, other_user = FakeWS(), FakeWS(), FakeWS()
    mgr._meta = {target: ("u1", "w1"), same_user_other_ws: ("u1", "w2"), other_user: ("u2", "w1")}
    anyio.run(mgr._on_control, '{"action": "kick", "user_id": "u1", "workshop_ids": ["w1"]}')
    assert (target.closed, same_user_other_ws.closed, other_user.closed) == (True, False, False)


def test_finishing_the_last_phase_closes_the_session(client, room, db, monkeypatch):
    monkeypatch.setattr("app.api.ws_router.OBSERVER_GRACE_SECONDS", 0)
    ws_t, t, _ = _connect(client, room, "t")
    for _ in range(7):  # force through all 7 phases
        t.send_json({"action": "next_phase", "force": True})
        _until(t, "next_phase")
    assert _state_where(t, lambda s: s["completed"])
    ws_t.__exit__(None, None, None)

    db.expire_all()
    s = db.get(Session, __import__("uuid").UUID(room["s"]))
    assert s.status == "completed" and s.completed_at is not None
    for _ in range(50):  # the server's disconnect cleanup runs just after the socket closes
        if room["s"] not in group_state_store._local:
            break
        __import__("time").sleep(0.05)
    assert room["s"] not in group_state_store._local  # finished + empty → freed


def test_group_card_and_answer_are_saved(client, room, db):
    ws_t, t, _ = _connect(client, room, "t")
    t.send_json({"action": "set_card", "card_id": "c-1", "question_text": "What is the problem?", "phase": "understand"})
    t.send_json({"action": "update_answer", "answer": "Traffic jams"})
    _until(t, "update_answer")
    t.send_json({"action": "draw_card"})
    _until(t, "draw_card")
    _state_where(t, lambda s: s["phase_card_indices"]["understand"] == 1)
    ws_t.__exit__(None, None, None)

    db.expire_all()
    saved = [i for i in db.get(Session, __import__("uuid").UUID(room["s"])).card_sequence if i.get("type") == "group_card"]
    assert len(saved) == 1
    assert (saved[0]["card_id"], saved[0]["question_text"], saved[0]["answer"], saved[0]["outcome"]) == (
        "c-1", "What is the problem?", "Traffic jams", "new_card")
