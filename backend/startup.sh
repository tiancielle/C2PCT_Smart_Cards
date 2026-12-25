#!/bin/sh
# Backend container entry point: apply database migrations, then start the API.
# Only the API container runs this (the worker runs "python -m app.worker"), so
# migrations never run twice at the same time.
#
# One gunicorn worker on purpose: live group sessions and their WebSocket
# connections are held in this process memory.
set -e

alembic upgrade head

exec gunicorn app.main:app \
  --worker-class uvicorn.workers.UvicornWorker \
  --workers 1 \
  --bind "0.0.0.0:${PORT:-8000}" \
  --timeout 120 \
  --graceful-timeout 30 \
  --forwarded-allow-ips "*" \
  --access-logfile -
