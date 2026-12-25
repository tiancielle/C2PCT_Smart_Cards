"""
Background worker: runs the tasks the API puts in the background_tasks table.

    python -m app.worker

No Redis, no Celery: PostgreSQL is the queue. Each loop claims the next due
task with SELECT ... FOR UPDATE SKIP LOCKED, so several worker processes can
run side by side without ever taking the same task. A failed task is retried
with an increasing delay, up to its max_attempts, then marked 'failed' (the
error stays in last_error). A task left 'running' by a crashed worker is
picked up again after WORKER_STALE_SECONDS.

Task kinds (HANDLERS):
  observer  {"session_id": "<uuid>"}             cognitive analysis of a finished session
  email     {"to": "...", "subject": "...", "body": "..."}   plain-text e-mail via SMTP_*
"""

import logging
import signal
import smtplib
import threading
import uuid
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Any, Callable

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session as DbSession

import app.db.models  # noqa: F401 — registers every model
from app.core.config import settings
from app.db.database import get_session_local
from app.db.models import BackgroundTask

logger = logging.getLogger("app.worker")

RETRY_BASE_SECONDS = 30   # 30 s, 60 s, 120 s, ...
MAX_ERROR_LENGTH = 2000


# ─── Handlers ─────────────────────────────────────────────────────────────────

def handle_observer(payload: dict[str, Any]) -> None:
    from app.agents.observer import run_observer

    db = get_session_local()()
    try:
        run_observer(uuid.UUID(payload["session_id"]), db)
    finally:
        db.close()


def handle_email(payload: dict[str, Any]) -> None:
    if not settings.SMTP_HOST:
        raise RuntimeError("SMTP_HOST is not set: cannot send e-mail")
    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM or settings.SMTP_USER
    msg["To"] = payload["to"]
    msg["Subject"] = payload["subject"]
    msg.set_content(payload["body"])
    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=30) as smtp:
        if settings.SMTP_STARTTLS:
            smtp.starttls()
        if settings.SMTP_USER:
            smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        smtp.send_message(msg)


HANDLERS: dict[str, Callable[[dict[str, Any]], None]] = {
    "observer": handle_observer,
    "email": handle_email,
}


# ─── Queue ────────────────────────────────────────────────────────────────────

def _now() -> datetime:
    return datetime.now(timezone.utc)


def claim_next(db: DbSession) -> BackgroundTask | None:
    """Lock the next due task, mark it running and commit. None if the queue is empty."""
    now = _now()
    stale = now - timedelta(seconds=settings.WORKER_STALE_SECONDS)
    stmt = (
        select(BackgroundTask)
        .where(or_(
            and_(BackgroundTask.status == "pending", BackgroundTask.run_after <= now),
            and_(BackgroundTask.status == "running", BackgroundTask.locked_at < stale),
        ))
        .order_by(BackgroundTask.run_after)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    task = db.scalars(stmt).first()
    if task is None:
        db.rollback()
        return None
    task.status = "running"
    task.locked_at = now
    task.attempts += 1
    db.commit()
    return task


def run_task(db: DbSession, task: BackgroundTask) -> None:
    """Run one claimed task and record the outcome (done / retry later / failed)."""
    handler = HANDLERS.get(task.kind)
    try:
        if handler is None:
            raise ValueError(f"unknown task kind {task.kind!r}")
        handler(task.payload or {})
    except Exception as e:  # noqa: BLE001 — any failure is recorded on the task
        db.rollback()
        task.last_error = f"{type(e).__name__}: {e}"[:MAX_ERROR_LENGTH]
        task.locked_at = None
        if handler is None or task.attempts >= task.max_attempts:
            task.status = "failed"
            task.finished_at = _now()
            logger.error("Task %s (%s) failed for good: %s", task.id, task.kind, task.last_error)
        else:
            task.status = "pending"
            task.run_after = _now() + timedelta(seconds=RETRY_BASE_SECONDS * 2 ** (task.attempts - 1))
            logger.warning("Task %s (%s) failed, retry at %s: %s", task.id, task.kind, task.run_after, task.last_error)
    else:
        task.status = "done"
        task.finished_at = _now()
        task.last_error = None
        logger.info("Task %s (%s) done", task.id, task.kind)
    db.commit()


def run_once() -> bool:
    """Claim and run one task. Returns False when there was nothing to do."""
    db = get_session_local()()
    try:
        task = claim_next(db)
        if task is None:
            return False
        run_task(db, task)
        return True
    finally:
        db.close()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    stop = threading.Event()

    def _stop(signum, _frame):
        logger.info("Signal %s received, stopping after the current task", signum)
        stop.set()

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    logger.info("Worker started (poll every %ss, handlers: %s)", settings.WORKER_POLL_SECONDS, ", ".join(HANDLERS))
    while not stop.is_set():
        try:
            busy = run_once()
        except Exception:  # noqa: BLE001 — e.g. database restarting: wait and retry
            logger.exception("Worker loop error")
            busy = False
        if not busy:
            stop.wait(settings.WORKER_POLL_SECONDS)
    logger.info("Worker stopped")


if __name__ == "__main__":
    main()
