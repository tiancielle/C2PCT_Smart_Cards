# C2PCT backend image (FastAPI API and background worker share this image).
#   API:    sh startup.sh          (default: migrations, then gunicorn)
#   Worker: python -m app.worker

# ── Stage 1: install dependencies into a virtualenv ──────────────────────────
FROM python:3.12-slim AS builder

# Generous timeout/retries: large wheels on a slow connection otherwise abort the build
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DEFAULT_TIMEOUT=120 \
    PIP_RETRIES=10

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY requirements.txt .
RUN pip install -r requirements.txt

# ── Stage 2: runtime ─────────────────────────────────────────────────────────
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    AUDIO_STORAGE_DIR=/data/audio

# Non-root user; /data/audio is where the audio volume is mounted
RUN groupadd --system --gid 1001 app \
 && useradd --system --uid 1001 --gid app --no-create-home app \
 && mkdir -p /data/audio \
 && chown -R app:app /data

COPY --from=builder /opt/venv /opt/venv

WORKDIR /app
COPY --chown=app:app . .

USER app
EXPOSE 8000

CMD ["sh", "startup.sh"]
