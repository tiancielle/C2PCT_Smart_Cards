"""
Group-session saving (one card_sequence, tagged per member) and session access rules.
"""

import uuid

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.db.models import Session, Workshop, WorkshopParticipant
from tests.test_admin_users import _auth, _make_user
from tests.test_api import _make_interaction


def _complete(client: TestClient, session_id, headers=None, card_id=None):
    payload = {"interactions": [_make_interaction(card_id or str(uuid.uuid4()))]}
    return client.post(f"/api/sessions/{session_id}/complete", json=payload, headers=headers or {})


def _group(db: DBSession):
    teacher = _make_user(db, "t@example.com", role="teacher")
    a = _make_user(db, "a@example.com")
    b = _make_user(db, "b@example.com")
    outsider = _make_user(db, "x@example.com")
    w = Workshop(nom="W", admin_id=teacher.id)
    db.add(w)
    db.flush()
    db.add_all([WorkshopParticipant(workshop_id=w.id, user_id=u.id) for u in (teacher, a, b)])
    s = Session(user_id=teacher.id, workshop_id=w.id, mode="group")
    db.add(s)
    db.commit()
    return s.id, a, b, outsider


class TestGroupCompletion:
    def test_every_member_is_saved_incrementally(self, client: TestClient, db: DBSession) -> None:
        sid, a, b, _ = _group(db)
        ha, hb = _auth(client, a.email), _auth(client, b.email)

        assert _complete(client, sid, ha).status_code == 200
        assert _complete(client, sid, hb).status_code == 200
        # Saves are incremental: a's next save replaces their previous one
        payload = {"interactions": [_make_interaction(str(uuid.uuid4())) for _ in range(2)]}
        assert client.post(f"/api/sessions/{sid}/complete", json=payload, headers=ha).status_code == 200

        db.expire_all()
        s = db.get(Session, sid)
        assert s.status == "active"  # only the live session closes it, when the group finishes
        owners = [i["user_id"] for i in s.card_sequence]
        assert owners.count(str(a.id)) == 2 and owners.count(str(b.id)) == 1

        own = client.get(f"/api/sessions/{sid}/results", headers=ha).json()["interactions"]
        assert [i["user_id"] for i in own] == [str(a.id)] * 2

    def test_non_members_are_rejected(self, client: TestClient, db: DBSession) -> None:
        sid, _, _, outsider = _group(db)
        assert _complete(client, sid).status_code == 403
        assert _complete(client, sid, _auth(client, outsider.email)).status_code == 403
        assert client.get(f"/api/sessions/{sid}/results").status_code == 403


class TestPersonalAndGuestSessions:
    def test_personal_session_is_owner_only(self, client: TestClient, db: DBSession) -> None:
        owner = _make_user(db, "o@example.com")
        other = _make_user(db, "x@example.com")
        sid = client.post("/api/sessions", headers=_auth(client, owner.email)).json()["session_id"]

        assert client.get(f"/api/sessions/{sid}/results", headers=_auth(client, other.email)).status_code == 403
        assert client.get(f"/api/sessions/{sid}/results").status_code == 403
        res = _complete(client, sid, _auth(client, owner.email))
        assert res.status_code == 200
        db.expire_all()
        assert db.get(Session, uuid.UUID(sid)).status == "completed"

    def test_guest_session_stays_open(self, client: TestClient) -> None:
        sid = client.post("/api/sessions").json()["session_id"]
        assert _complete(client, sid).status_code == 200
        assert client.get(f"/api/sessions/{sid}/results").status_code == 200

    def test_client_cannot_spoof_user_id(self, client: TestClient, db: DBSession) -> None:
        sid = client.post("/api/sessions").json()["session_id"]
        interaction = {**_make_interaction(str(uuid.uuid4())), "user_id": str(uuid.uuid4())}
        client.post(f"/api/sessions/{sid}/complete", json={"interactions": [interaction]})
        db.expire_all()
        assert "user_id" not in db.get(Session, uuid.UUID(sid)).card_sequence[0]


class TestGroupEndPage:
    def test_member_evaluation_is_saved_per_person(self, client: TestClient, db: DBSession) -> None:
        sid, a, b, _ = _group(db)
        ha = _auth(client, a.email)
        payload = {"interactions": [_make_interaction(str(uuid.uuid4()))], "post_confidence": 8, "post_satisfaction": 6}
        assert client.post(f"/api/sessions/{sid}/complete", json=payload, headers=ha).status_code == 200
        _complete(client, sid, ha)  # a later incremental save must keep the evaluation

        res = client.get(f"/api/sessions/{sid}/results", headers=ha).json()
        assert (res["post_confidence"], res["post_satisfaction"]) == (8, 6)
        assert len(res["interactions"]) == 1
        other = client.get(f"/api/sessions/{sid}/results", headers=_auth(client, b.email)).json()
        assert other["post_confidence"] is None  # b never rated

    def test_only_host_creates_synthesis_everyone_reads_it(self, client: TestClient, db: DBSession, monkeypatch) -> None:
        async def fake_summary(history, locale="en"):
            return f"summary ({locale})"
        monkeypatch.setattr("app.agents.nodes.generate_group_summary", fake_summary)
        sid, a, _, _ = _group(db)
        host = db.get(Session, sid).user_id
        from app.db.models import User
        hh, ha = _auth(client, db.get(User, host).email), _auth(client, a.email)

        assert client.post(f"/api/groups/{sid}/summary", headers=ha).status_code == 403
        assert client.get(f"/api/groups/{sid}/summary", headers=ha).json()["ai_synthesis"] is None
        assert client.post(f"/api/groups/{sid}/summary?locale=fr", headers=hh).json()["ai_synthesis"] == "summary (fr)"
        client.post(f"/api/groups/{sid}/summary", headers=hh)  # regenerate overwrites

        assert client.get(f"/api/groups/{sid}/summary", headers=ha).json()["ai_synthesis"] == "summary (en)"
        assert client.get(f"/api/sessions/{sid}/results", headers=ha).json()["group_summary"] == "summary (en)"
        db.expire_all()
        assert sum(i.get("type") == "group_summary" for i in db.get(Session, sid).card_sequence) == 1
