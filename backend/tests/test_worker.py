"""Lot 2: background task table and worker (app/worker.py)."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import worker
from app.api import ws_router
from app.core.config import settings
from app.core.tasks import enqueue_task
from app.db import database
from app.db.models import BackgroundTask, Session
from tests.conftest import TestSessionLocal


@pytest.fixture
def queue(db, monkeypatch):
    """The worker opens its own sessions: point them at the test database."""
    monkeypatch.setattr(database, "_SessionLocal", TestSessionLocal)
    return db


def _tasks(db) -> list[BackgroundTask]:
    db.expire_all()
    return db.query(BackgroundTask).order_by(BackgroundTask.created_at).all()


def _add(db, kind="observer", payload=None, **kw) -> BackgroundTask:
    task = enqueue_task(db, kind, payload or {"session_id": str(uuid.uuid4())}, **kw)
    db.commit()
    return task


# ── Enqueueing from the API ───────────────────────────────────────────────────

def test_completing_a_solo_session_queues_one_observer_task(client: TestClient, seeded_cards, db):
    session_id = client.post("/api/sessions").json()["session_id"]
    interaction = {
        "card_id": str(seeded_cards[0].id), "phase": "understand", "rating": "like",
        "action_taken": "next_step", "timestamp": datetime.now(timezone.utc).isoformat(),
        "time_spent_seconds": 30, "question_text": "Q",
    }
    assert client.post(f"/api/sessions/{session_id}/complete", json={"interactions": [interaction]}).status_code == 200

    tasks = _tasks(db)
    assert [(t.kind, t.payload, t.status) for t in tasks] == [("observer", {"session_id": session_id}, "pending")]


def test_finishing_a_group_session_queues_one_delayed_observer_task(queue, monkeypatch):
    session = Session(mode="group", status="active")
    queue.add(session)
    queue.commit()
    monkeypatch.setattr(ws_router, "OBSERVER_GRACE_SECONDS", 30)

    ws_router._mark_completed(str(session.id))
    ws_router._mark_completed(str(session.id))  # second call: already completed, nothing queued

    tasks = _tasks(queue)
    assert len(tasks) == 1
    assert tasks[0].payload == {"session_id": str(session.id)}
    # Delayed so the members' last saves land first; not claimable yet
    assert worker.claim_next(queue) is None


# ── Claiming and running ──────────────────────────────────────────────────────

def test_a_successful_task_is_marked_done(queue, monkeypatch):
    seen = []
    monkeypatch.setitem(worker.HANDLERS, "observer", seen.append)
    task = _add(queue)

    assert worker.run_once() is True
    assert seen == [task.payload]
    [done] = _tasks(queue)
    assert (done.status, done.attempts, done.last_error) == ("done", 1, None)
    assert done.finished_at is not None
    assert worker.run_once() is False  # queue empty


def test_a_failing_task_is_retried_later_then_marked_failed(queue, monkeypatch):
    def boom(_payload):
        raise RuntimeError("LLM down")
    monkeypatch.setitem(worker.HANDLERS, "observer", boom)
    _add(queue, max_attempts=2)

    assert worker.run_once() is True
    [task] = _tasks(queue)
    assert (task.status, task.attempts) == ("pending", 1)
    assert task.last_error == "RuntimeError: LLM down"
    assert worker.run_once() is False  # retry is scheduled in the future

    task.run_after = datetime.now(timezone.utc) - timedelta(seconds=1)
    queue.commit()
    assert worker.run_once() is True
    [task] = _tasks(queue)
    assert (task.status, task.attempts) == ("failed", 2)


def test_an_unknown_kind_fails_immediately(queue):
    _add(queue, kind="does-not-exist", max_attempts=5)
    worker.run_once()
    [task] = _tasks(queue)
    assert task.status == "failed"
    assert "unknown task kind" in task.last_error


def test_a_delayed_task_waits_for_run_after(queue):
    _add(queue, delay_seconds=60)
    assert worker.claim_next(queue) is None


def test_a_task_left_running_by_a_crashed_worker_is_picked_up_again(queue, monkeypatch):
    monkeypatch.setitem(worker.HANDLERS, "observer", lambda _p: None)
    task = _add(queue)
    task.status = "running"
    task.attempts = 1
    task.locked_at = datetime.now(timezone.utc) - timedelta(seconds=settings.WORKER_STALE_SECONDS + 5)
    queue.commit()

    assert worker.run_once() is True
    [task] = _tasks(queue)
    assert (task.status, task.attempts) == ("done", 2)


def test_a_recently_claimed_task_is_not_taken_twice(queue):
    _add(queue)
    assert worker.claim_next(queue) is not None
    assert worker.claim_next(queue) is None


# ── Handlers ──────────────────────────────────────────────────────────────────

def test_observer_handler_runs_the_observer_on_the_session(queue, monkeypatch):
    calls = []
    monkeypatch.setattr("app.agents.observer.run_observer", lambda sid, db: calls.append(sid))
    sid = uuid.uuid4()
    worker.handle_observer({"session_id": str(sid)})
    assert calls == [sid]


def test_email_handler_needs_smtp_host(monkeypatch):
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    with pytest.raises(RuntimeError, match="SMTP_HOST"):
        worker.handle_email({"to": "a@example.org", "subject": "s", "body": "b"})


def test_email_handler_sends_through_smtp(monkeypatch):
    sent = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            sent["server"] = (host, port)
        def __enter__(self):
            return self
        def __exit__(self, *exc):
            return False
        def starttls(self):
            sent["tls"] = True
        def login(self, user, password):
            sent["login"] = user
        def send_message(self, msg):
            sent["msg"] = msg

    monkeypatch.setattr(worker.smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.org")
    monkeypatch.setattr(settings, "SMTP_PORT", 2525)
    monkeypatch.setattr(settings, "SMTP_USER", "bot@example.org")
    monkeypatch.setattr(settings, "SMTP_FROM", "C2PCT <bot@example.org>")
    monkeypatch.setattr(settings, "SMTP_STARTTLS", True)

    worker.handle_email({"to": "student@example.org", "subject": "Invitation", "body": "Hello"})

    assert sent["server"] == ("smtp.example.org", 2525)
    assert sent["tls"] is True and sent["login"] == "bot@example.org"
    assert sent["msg"]["To"] == "student@example.org"
    assert sent["msg"]["Subject"] == "Invitation"
    assert sent["msg"].get_content().strip() == "Hello"
