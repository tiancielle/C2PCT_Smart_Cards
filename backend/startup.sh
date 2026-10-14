#!/bin/sh
# Production start command (Azure App Service → Configuration → Startup Command: "sh startup.sh").
# One worker by default: live group-session state lives in memory unless REDIS_URL points to a
# reachable Redis — only then raise WEB_CONCURRENCY. Migrations are run manually (shared Supabase DB).
exec gunicorn app.main:app \
  --worker-class uvicorn.workers.UvicornWorker \
  --workers "${WEB_CONCURRENCY:-1}" \
  --bind "0.0.0.0:${PORT:-8000}" \
  --timeout 600
