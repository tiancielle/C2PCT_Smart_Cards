"""
Teacher/admin views: a student's answer history and the session library.
"""

import uuid

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.db.models import Session, TeacherStudent, Workshop, WorkshopParticipant
from tests.test_admin_users import _auth, _make_user
from tests.test_api import _make_interaction


def _seed(db: DBSession):
    admin = _make_user(db, "admin@example.com", role="admin")
    teacher = _make_user(db, "t@example.com", role="teacher")
    other = _make_user(db, "t2@example.com", role="teacher")
    student = _make_user(db, "s@example.com")
    mine, theirs = Workshop(nom="Class A", admin_id=teacher.id), Workshop(nom="Class B", admin_id=other.id)
    db.add_all([mine, theirs])
    db.flush()
    db.add_all([WorkshopParticipant(workshop_id=w.id, user_id=student.id) for w in (mine, theirs)])
    db.add(TeacherStudent(teacher_id=teacher.id, student_id=student.id, status="accepted"))
    sid = str(student.id)
    in_mine = Session(user_id=teacher.id, workshop_id=mine.id, mode="group", card_sequence=[
        {**_make_interaction(str(uuid.uuid4())), "user_answer": "mine", "user_id": sid},
        {"type": "member_evaluation", "user_id": sid, "post_confidence": 7},
        {"type": "group_card", "phase": "understand", "answer": "group answer", "outcome": "new_card"},
        {"type": "group_summary", "text": "Saved synthesis"},
    ])
    in_theirs = Session(user_id=other.id, workshop_id=theirs.id, mode="group", card_sequence=[
        {**_make_interaction(str(uuid.uuid4())), "user_answer": "theirs", "user_id": sid},
    ])
    personal = Session(user_id=student.id, card_sequence=[{**_make_interaction(str(uuid.uuid4())), "user_answer": "solo"}])
    db.add_all([in_mine, in_theirs, personal])
    db.commit()
    return admin, teacher, student, in_mine


def _answers(history):
    return sorted(a["user_answer"] for s in history["sessions"] for a in s["answers"])


def test_teacher_sees_student_history_in_own_workshops_only(client: TestClient, db: DBSession) -> None:
    _, teacher, student, _ = _seed(db)
    h = client.get(f"/api/teacher/students/{student.id}/history", headers=_auth(client, teacher.email)).json()
    assert _answers(h) == ["mine"]
    assert h["sessions"][0]["evaluation"]["post_confidence"] == 7
    assert h["sessions"][0]["workshop_name"] == "Class A"


def test_teacher_cannot_open_strangers(client: TestClient, db: DBSession) -> None:
    _, teacher, _, _ = _seed(db)
    stranger = _make_user(db, "x@example.com")
    res = client.get(f"/api/teacher/students/{stranger.id}/history", headers=_auth(client, teacher.email))
    assert res.status_code == 404


def test_admin_sees_everything(client: TestClient, db: DBSession) -> None:
    admin, _, student, _ = _seed(db)
    h = client.get(f"/api/teacher/students/{student.id}/history", headers=_auth(client, admin.email)).json()
    assert _answers(h) == ["mine", "solo", "theirs"]
    assert len(client.get("/api/teacher/sessions", headers=_auth(client, admin.email)).json()) == 2


def test_library_lists_own_sessions_with_synthesis(client: TestClient, db: DBSession) -> None:
    _, teacher, student, in_mine = _seed(db)
    th = _auth(client, teacher.email)
    lib = client.get("/api/teacher/sessions", headers=th).json()
    assert [(s["session_id"], s["summary"], s["members"], s["is_host"]) for s in lib] == [
        (str(in_mine.id), "Saved synthesis", 1, True)]

    detail = client.get(f"/api/teacher/sessions/{in_mine.id}", headers=th).json()
    assert detail["group_answers"][0]["answer"] == "group answer"
    assert detail["members"][0]["email"] == student.email

    other_session = [s for s in db.query(Session).all() if s.workshop_id and s.id != in_mine.id][0]
    assert client.get(f"/api/teacher/sessions/{other_session.id}", headers=th).status_code == 404


def test_admin_can_regenerate_any_synthesis(client: TestClient, db: DBSession, monkeypatch) -> None:
    async def fake(history, locale="en"):
        return "new synthesis"
    monkeypatch.setattr("app.agents.nodes.generate_group_summary", fake)
    admin, _, _, in_mine = _seed(db)
    res = client.post(f"/api/groups/{in_mine.id}/summary", headers=_auth(client, admin.email))
    assert res.status_code == 200 and res.json()["ai_synthesis"] == "new synthesis"
