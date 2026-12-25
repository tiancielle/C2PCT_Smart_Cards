"""Enqueue work for the background worker (app/worker.py).

The API never runs slow work (LLM analysis, e-mails) in the request: it inserts
a row in background_tasks and the worker process picks it up. The row is added
to the caller's session, so it is committed atomically with the caller's own
changes (call db.commit() afterwards).
"""

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session as DbSession

from app.core.config import settings
from app.db.models import BackgroundTask


def enqueue_task(
    db: DbSession,
    kind: str,
    payload: dict[str, Any],
    *,
    delay_seconds: float = 0,
    max_attempts: int | None = None,
) -> BackgroundTask:
    task = BackgroundTask(
        kind=kind,
        payload=payload,
        status="pending",
        attempts=0,
        max_attempts=max_attempts or settings.TASK_MAX_ATTEMPTS,
        run_after=datetime.now(timezone.utc) + timedelta(seconds=delay_seconds),
    )
    db.add(task)
    return task
