"""
Research CSV: one row per answered card (individual + group), scoped per role.
"""

import io
import uuid

import pandas as pd
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.api.export import COLUMNS
from app.db.models import Session, SessionParticipants, Workshop, WorkshopParticipant
from tests.test_admin_users import _auth, _make_user
from tests.test_api import _make_interaction


def _csv(client: TestClient, url: str, headers) -> pd.DataFrame:
    res = client.get(url, headers=headers)
    assert res.status_code == 200, res.text
    return pd.read_csv(io.StringIO(res.text))


def _seed(db: DBSession):
    admin = _make_user(db, "admin@example.com", role="admin")
    teacher = _make_user(db, "t@example.com", role="teacher")
    other_teacher = _make_user(db, "t2@example.com", role="teacher")
    student = _make_user(db, "s@example.com")
    student.discipline, student.experience_ia, student.langue = "students", "beginner", "fr"

    mine = Workshop(nom="Class A", admin_id=teacher.id)
    theirs = Workshop(nom="Class B", admin_id=other_teacher.id)
    db.add_all([mine, theirs])
    db.flush()
    db.add_all([WorkshopParticipant(workshop_id=w.id, user_id=u.id)
                for w, u in ((mine, teacher), (mine, student), (theirs, other_teacher))])

    card_id = str(uuid.uuid4())
    group = Session(user_id=teacher.id, workshop_id=mine.id, mode="group", pre_confidence=9, status="completed")
    group.card_sequence = [
        {**_make_interaction(card_id), "user_id": str(student.id)},
        {"type": "member_evaluation", "user_id": str(student.id), "post_confidence": 9, "post_cognitive_load": 4},
        {"type": "group_summary", "text": "The group did well."},
        {"type": "group_card", "phase": "understand", "card_index": 0, "card_id": card_id,
         "question_text": "Q?", "answer": "our answer", "justification": "because", "outcome": "vote_accepted",
         "timestamp": "2026-10-14T10:00:00+00:00"},
    ]
    other_group = Session(user_id=other_teacher.id, workshop_id=theirs.id, mode="group")
    other_group.card_sequence = [{"type": "group_card", "phase": "understand", "answer": "x", "outcome": "new_card"}]
    personal = Session(user_id=student.id, pre_confidence=3, post_confidence=7, post_satisfaction=8)
    personal.card_sequence = [
        {**_make_interaction(card_id), "phase": "understand"},
        {"type": "phase_evaluation", "phase": "understand", "perceived_difficulty": 6},
    ]
    db.add_all([group, other_group, personal])
    db.flush()
    db.add(SessionParticipants(session_id=group.id, user_id=student.id))
    db.commit()
    return admin, teacher, student, group, personal


def test_admin_gets_every_row_with_full_columns(client: TestClient, db: DBSession) -> None:
    admin, _, student, group, personal = _seed(db)
    df = _csv(client, "/api/admin/export/csv", _auth(client, admin.email))

    assert list(df.columns) == COLUMNS
    assert len(df) == 4  # group member answer + group answer + other workshop's group answer + personal answer

    member = df[(df.session_id == str(group.id)) & (df.row_type == "individual_answer")].iloc[0]
    assert member.participant_code.startswith("P-") and member.user_langue == "fr"
    assert student.email not in df.to_csv() and str(student.id) not in df.to_csv()  # nothing identifying
    assert member.user_experience_ia == "beginner" and member.workshop_name == "Class A"
    assert pd.notna(member.joined_session_at)
    assert pd.isna(member.pre_confidence)  # group rows never show the host's evaluations
    assert (member.post_confidence, member.post_cognitive_load) == (9, 4)  # the member's own
    assert member.group_summary == "The group did well."

    group_row = df[(df.session_id == str(group.id)) & (df.row_type == "group_answer")].iloc[0]
    assert (group_row.group_answer, group_row.group_justification, group_row.group_phase_outcome) == (
        "our answer", "because", "vote_accepted")
    assert group_row.card_question_text == "Q?"

    solo = df[df.session_id == str(personal.id)].iloc[0]
    assert (solo.pre_confidence, solo.post_confidence, solo.post_satisfaction) == (3, 7, 8)
    assert solo.phase_perceived_difficulty == 6


def test_teacher_only_gets_own_workshops(client: TestClient, db: DBSession) -> None:
    _, teacher, _, group, _ = _seed(db)
    df = _csv(client, "/api/teacher/export/csv", _auth(client, teacher.email))
    assert set(df.session_id) == {str(group.id)}  # not the student's personal session, not Class B
    assert sorted(df.row_type) == ["group_answer", "individual_answer"]

    stats = client.get("/api/teacher/stats/overview", headers=_auth(client, teacher.email)).json()
    assert stats["total_sessions"] == 1 and stats["total_participants"] == 1


def test_legacy_rows_are_not_misattributed(client: TestClient, db: DBSession) -> None:
    admin = _make_user(db, "admin@example.com", role="admin")
    host = _make_user(db, "host@example.com", role="teacher")
    w = Workshop(nom="Old", admin_id=host.id)
    db.add(w)
    db.flush()
    # Saved before this change: no user_id on the group answer, status never updated
    old = Session(user_id=host.id, workshop_id=w.id, mode="group", status="active")
    old.card_sequence = [_make_interaction(str(uuid.uuid4()))]
    old.completed_at = __import__("datetime").datetime(2026, 9, 1)
    db.add(old)
    db.commit()

    row = _csv(client, "/api/admin/export/csv", _auth(client, admin.email)).iloc[0]
    assert row.participant_code == "unknown"
    assert row.session_status == "completed"


def test_participant_code_is_stable_and_distinct() -> None:
    from app.api.export import participant_code
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    assert participant_code(a) == participant_code(a) != participant_code(b)


def test_teacher_without_sessions_sees_no_insights(client: TestClient, db: DBSession) -> None:
    from app.db.models import CognitiveEvent
    other = _make_user(db, "o@example.com")
    s = Session(user_id=other.id)
    db.add(s)
    db.flush()
    db.add(CognitiveEvent(session_id=s.id, event_type="bias_detected", indicator_key="k", confidence=0.9))
    db.commit()
    teacher = _make_user(db, "t@example.com", role="teacher")
    stats = client.get("/api/teacher/stats/overview", headers=_auth(client, teacher.email)).json()
    assert stats["cognitive_insights"] == []


def test_duration_is_median_not_skewed_by_abandoned_session(client: TestClient, db: DBSession) -> None:
    from datetime import datetime, timedelta
    admin = _make_user(db, "admin@example.com", role="admin")
    start = datetime(2026, 10, 1, 10, 0)
    for minutes in (2, 3, 4, 2880):  # one session left open for two days
        db.add(Session(created_at=start, completed_at=start + timedelta(minutes=minutes), card_sequence=[]))
    db.commit()
    stats = client.get("/api/admin/stats/overview", headers=_auth(client, admin.email)).json()
    assert stats["avg_session_duration_minutes"] == 3.5
