"""
Tests for admin user management — /api/admin/users CRUD.
"""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.core.security import get_password_hash
from app.db.models import Session, TeacherStudent, User, Workshop, WorkshopInvitation, WorkshopParticipant
from tests.conftest import test_engine

PASSWORD = "password123"


def _make_user(db: DBSession, email: str, role: str = "participant") -> User:
    user = User(id=uuid.uuid4(), email=email, hashed_password=get_password_hash(PASSWORD), role=role)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _auth(client: TestClient, email: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.fixture
def admin(client: TestClient, db: DBSession) -> tuple[User, dict[str, str]]:
    user = _make_user(db, "admin@example.com", role="admin")
    return user, _auth(client, user.email)


@pytest.fixture
def enforce_fks(setup_database):
    """SQLite ignores FOREIGN KEY clauses unless asked; turn them on for one test."""
    with test_engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
    yield
    with test_engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=OFF")


class TestAccess:
    def test_requires_auth(self, client: TestClient) -> None:
        assert client.get("/api/admin/users").status_code in (401, 403)

    @pytest.mark.parametrize("role", ["participant", "teacher"])
    def test_non_admin_forbidden(self, client: TestClient, db: DBSession, role: str) -> None:
        _make_user(db, f"{role}@example.com", role=role)
        headers = _auth(client, f"{role}@example.com")
        assert client.get("/api/admin/users", headers=headers).status_code == 403
        assert client.post(
            "/api/admin/users", headers=headers, json={"email": "x@example.com", "password": PASSWORD}
        ).status_code == 403


class TestListAndGet:
    def test_list_includes_session_counts(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        bob = _make_user(db, "bob@example.com")
        db.add_all([Session(user_id=bob.id), Session(user_id=bob.id)])
        db.commit()

        res = client.get("/api/admin/users", headers=headers)
        assert res.status_code == 200
        by_email = {u["email"]: u for u in res.json()}
        assert by_email["bob@example.com"]["session_count"] == 2
        assert by_email["admin@example.com"]["session_count"] == 0
        assert "hashed_password" not in by_email["bob@example.com"]

    def test_list_filters(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        _make_user(db, "alice@uni.edu", role="teacher")
        _make_user(db, "bob@example.com")

        res = client.get("/api/admin/users", headers=headers, params={"role": "teacher"})
        assert [u["email"] for u in res.json()] == ["alice@uni.edu"]

        res = client.get("/api/admin/users", headers=headers, params={"q": "UNI"})
        assert [u["email"] for u in res.json()] == ["alice@uni.edu"]

    def test_list_tolerates_legacy_demographics(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        legacy = _make_user(db, "legacy@example.com")
        legacy.discipline = "computer science"  # not in FOS_CHOICES
        db.commit()
        assert client.get("/api/admin/users", headers=headers).status_code == 200

    def test_get_404(self, client: TestClient, admin) -> None:
        _, headers = admin
        assert client.get(f"/api/admin/users/{uuid.uuid4()}", headers=headers).status_code == 404


class TestCreate:
    def test_create_with_role_can_log_in(self, client: TestClient, admin) -> None:
        _, headers = admin
        res = client.post(
            "/api/admin/users",
            headers=headers,
            json={"email": "New.Teacher@Example.com", "password": PASSWORD, "role": "teacher", "pays": "fr"},
        )
        assert res.status_code == 201, res.text
        body = res.json()
        assert body["email"] == "new.teacher@example.com"
        assert body["role"] == "teacher"
        assert body["pays"] == "FR"

        me = client.get("/auth/me", headers=_auth(client, "new.teacher@example.com"))
        assert me.json()["role"] == "teacher"

    def test_create_defaults_to_participant(self, client: TestClient, admin) -> None:
        _, headers = admin
        res = client.post("/api/admin/users", headers=headers, json={"email": "p@example.com", "password": PASSWORD})
        assert res.json()["role"] == "participant"

    def test_create_duplicate_email_409(self, client: TestClient, admin) -> None:
        _, headers = admin
        res = client.post(
            "/api/admin/users", headers=headers, json={"email": "admin@example.com", "password": PASSWORD}
        )
        assert res.status_code == 409

    @pytest.mark.parametrize(
        "payload",
        [
            {"email": "a@example.com", "password": "short"},
            {"email": "a@example.com", "password": PASSWORD, "role": "superuser"},
            {"email": "not-an-email", "password": PASSWORD},
        ],
    )
    def test_create_validation(self, client: TestClient, admin, payload) -> None:
        _, headers = admin
        assert client.post("/api/admin/users", headers=headers, json=payload).status_code == 422


class TestUpdate:
    def test_partial_update(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        bob = _make_user(db, "bob@example.com")
        bob.discipline = "students"
        db.commit()

        res = client.patch(f"/api/admin/users/{bob.id}", headers=headers, json={"role": "teacher", "langue": "fr"})
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["role"] == "teacher"
        assert body["langue"] == "fr"
        assert body["discipline"] == "students"  # untouched

    def test_clear_field_with_null(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        bob = _make_user(db, "bob@example.com")
        bob.discipline = "students"
        db.commit()
        res = client.patch(f"/api/admin/users/{bob.id}", headers=headers, json={"discipline": None})
        assert res.json()["discipline"] is None

    def test_password_reset(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        bob = _make_user(db, "bob@example.com")
        res = client.patch(f"/api/admin/users/{bob.id}", headers=headers, json={"password": "newpassword1"})
        assert res.status_code == 200
        assert client.post("/auth/login", json={"email": bob.email, "password": PASSWORD}).status_code == 401
        assert client.post("/auth/login", json={"email": bob.email, "password": "newpassword1"}).status_code == 200

    def test_email_conflict_409(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        bob = _make_user(db, "bob@example.com")
        res = client.patch(f"/api/admin/users/{bob.id}", headers=headers, json={"email": "admin@example.com"})
        assert res.status_code == 409

    def test_cannot_change_own_role(self, client: TestClient, admin) -> None:
        me, headers = admin
        res = client.patch(f"/api/admin/users/{me.id}", headers=headers, json={"role": "participant"})
        assert res.status_code == 400

    def test_demoting_teacher_clears_student_links(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        teacher = _make_user(db, "t@example.com", role="teacher")
        student = _make_user(db, "s@example.com")
        db.add(TeacherStudent(teacher_id=teacher.id, student_id=student.id))
        db.commit()

        res = client.patch(f"/api/admin/users/{teacher.id}", headers=headers, json={"role": "participant"})
        assert res.status_code == 200
        db.expire_all()
        assert db.query(TeacherStudent).count() == 0


class TestDelete:
    def test_delete(self, client: TestClient, db: DBSession, admin) -> None:
        _, headers = admin
        bob = _make_user(db, "bob@example.com")
        assert client.delete(f"/api/admin/users/{bob.id}", headers=headers).status_code == 204
        assert client.get(f"/api/admin/users/{bob.id}", headers=headers).status_code == 404

    def test_cannot_delete_self(self, client: TestClient, admin) -> None:
        me, headers = admin
        assert client.delete(f"/api/admin/users/{me.id}", headers=headers).status_code == 400

    def test_delete_404(self, client: TestClient, admin) -> None:
        _, headers = admin
        assert client.delete(f"/api/admin/users/{uuid.uuid4()}", headers=headers).status_code == 404

    def test_delete_workshop_owner_keeps_sessions(self, client: TestClient, db: DBSession, admin, enforce_fks) -> None:
        """Mirrors the Postgres ON DELETE rules: owned workshops go, sessions stay anonymised."""
        _, headers = admin
        owner = _make_user(db, "owner@example.com")
        workshop = Workshop(nom="W", admin_id=owner.id)
        db.add(workshop)
        db.flush()
        db.add(WorkshopParticipant(workshop_id=workshop.id, user_id=owner.id))
        session = Session(user_id=owner.id, workshop_id=workshop.id)
        db.add(session)
        db.commit()
        session_id = session.id

        assert client.delete(f"/api/admin/users/{owner.id}", headers=headers).status_code == 204

        db.expire_all()
        assert db.query(Workshop).count() == 0
        kept = db.get(Session, session_id)
        assert kept is not None and kept.user_id is None and kept.workshop_id is None


class TestTeacherRemoveStudent:
    def test_remove_kicks_from_owned_workshops_keeps_sessions(self, client: TestClient, db: DBSession) -> None:
        teacher = _make_user(db, "t@example.com", role="teacher")
        other = _make_user(db, "o@example.com", role="teacher")
        student = _make_user(db, "s@example.com")
        mine = Workshop(nom="Mine", admin_id=teacher.id)
        theirs = Workshop(nom="Theirs", admin_id=other.id)
        db.add_all([mine, theirs])
        db.flush()
        db.add_all([
            TeacherStudent(teacher_id=teacher.id, student_id=student.id),
            WorkshopParticipant(workshop_id=mine.id, user_id=student.id),
            WorkshopParticipant(workshop_id=theirs.id, user_id=student.id),
            WorkshopInvitation(workshop_id=mine.id, email=student.email, status="pending"),
            Session(user_id=student.id, workshop_id=mine.id),
        ])
        db.commit()
        mine_id, theirs_id = mine.id, theirs.id

        res = client.delete(f"/api/teacher/students/{student.id}", headers=_auth(client, teacher.email))
        assert res.status_code == 204

        db.expire_all()
        memberships = {p.workshop_id for p in db.query(WorkshopParticipant).filter_by(user_id=student.id)}
        assert memberships == {theirs_id}
        assert db.query(WorkshopInvitation).filter_by(workshop_id=mine_id).count() == 0
        assert db.query(Session).filter_by(user_id=student.id).count() == 1
        assert db.query(TeacherStudent).count() == 0


class TestTeacherInvites:
    def _setup(self, client: TestClient, db: DBSession):
        teacher = _make_user(db, "t@example.com", role="teacher")
        student = _make_user(db, "s@example.com")
        db.add(Session(user_id=student.id))
        db.commit()
        return teacher, student, _auth(client, teacher.email), _auth(client, student.email)

    def test_invite_is_pending_and_hides_data_until_accepted(self, client: TestClient, db: DBSession) -> None:
        teacher, student, th, sh = self._setup(client, db)

        res = client.post("/api/teacher/students", headers=th, json={"email": student.email})
        assert res.status_code == 201 and res.json()["status"] == "pending"
        assert client.post("/api/teacher/students", headers=th, json={"email": student.email}).status_code == 409
        assert client.get("/api/teacher/stats/overview", headers=th).json()["total_sessions"] == 0

        mine = client.get("/api/teacher/my-teachers", headers=sh).json()
        assert [(m["teacher_email"], m["status"]) for m in mine] == [(teacher.email, "pending")]

        assert client.post(f"/api/teacher/my-teachers/{teacher.id}/accept", headers=sh).status_code == 204
        assert client.get("/api/teacher/students", headers=th).json()[0]["status"] == "accepted"
        assert client.get("/api/teacher/stats/overview", headers=th).json()["total_sessions"] == 1

    def test_reject_removes_invite(self, client: TestClient, db: DBSession) -> None:
        teacher, student, th, sh = self._setup(client, db)
        client.post("/api/teacher/students", headers=th, json={"email": student.email})
        assert client.post(f"/api/teacher/my-teachers/{teacher.id}/reject", headers=sh).status_code == 204
        assert client.get("/api/teacher/students", headers=th).json() == []
        # Can be re-invited after a refusal
        assert client.post("/api/teacher/students", headers=th, json={"email": student.email}).status_code == 201

    def test_student_can_leave(self, client: TestClient, db: DBSession) -> None:
        teacher, student, th, sh = self._setup(client, db)
        client.post("/api/teacher/students", headers=th, json={"email": student.email})
        assert client.delete(f"/api/teacher/my-teachers/{teacher.id}", headers=sh).status_code == 404  # still pending
        client.post(f"/api/teacher/my-teachers/{teacher.id}/accept", headers=sh)
        assert client.delete(f"/api/teacher/my-teachers/{teacher.id}", headers=sh).status_code == 204
        assert client.get("/api/teacher/students", headers=th).json() == []
