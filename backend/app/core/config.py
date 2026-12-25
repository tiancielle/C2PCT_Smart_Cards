"""
Application configuration using Pydantic BaseSettings.
All secrets and environment-specific values are read from environment variables.
Never hardcode secrets here.

Typing: Python 3.11+ built-in generics (list[str] instead of List[str]).
"""

import secrets

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central configuration for the C2PCT backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        # Silently ignore extra env vars injected by Docker Compose
        # (e.g. POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB).
        extra="ignore",
    )

    # ── Application ───────────────────────────────────────────────────────────
    APP_ENV: str = "development"
    APP_NAME: str = "C2PCT Smart Cards API"

    @property
    def API_DOCS_ENABLED(self) -> bool:
        """/docs, /redoc and /openapi.json are served everywhere except in production."""
        return self.APP_ENV != "production"

    # ── Database ──────────────────────────────────────────────────────────────
    DATABASE_URL: str = "postgresql://c2pct_user:c2pct_password@localhost:5432/c2pct_db"

    @field_validator("DATABASE_URL")
    @classmethod
    def strip_pgbouncer(cls, v: str) -> str:
        """Remove ?pgbouncer=true parameter as psycopg2 does not support it."""
        return v.replace("?pgbouncer=true", "").replace("&pgbouncer=true", "")


    # ── CORS ──────────────────────────────────────────────────────────────────
    # Comma-separated list of allowed origins. Only needed when the frontend is
    # served from another origin (local dev). In production Caddy serves both
    # on one domain, so the browser makes same-origin calls and this can be empty.
    ALLOWED_ORIGINS_STR: str = "http://localhost:3000,http://localhost:3001,http://localhost:3002"

    @property
    def ALLOWED_ORIGINS(self) -> list[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS_STR.split(",") if o.strip()]

    # ── JWT Auth ──────────────────────────────────────────────────────────────
    # IMPORTANT: Set SECRET_KEY to a strong random value in production via env var.
    # Generate one with: python -c "import secrets; print(secrets.token_hex(32))"
    SECRET_KEY: str = ""  # Unset → random per process (dev only; see SECRET_KEY_IS_RANDOM)
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    # ── Attempt limits on /auth (app/core/rate_limit.py); over the limit → 429 + Retry-After
    AUTH_RATE_WINDOW_SECONDS: int = 15 * 60       # Window for the two login limits below
    AUTH_LOGIN_MAX_FAILURES_PER_EMAIL: int = 5    # Failed logins for one address
    AUTH_LOGIN_MAX_FAILURES_PER_IP: int = 50      # Failed logins from one IP (a class shares one IP)
    AUTH_REGISTER_MAX_PER_IP: int = 50            # Accounts created from one IP...
    AUTH_REGISTER_WINDOW_SECONDS: int = 60 * 60   # ...per hour

    # ── LLM / Multi-Agent ────────────────────────────────────────────────────
    # Provider: "mistral" (cloud), "ollama" (local), "fake" (fixed replies, for tests).
    # Empty → no LLM: agents answer with their static fallback messages.
    LLM_PROVIDER: str = ""
    # Empty → the provider's default (see app.agents.llm.DEFAULT_MODELS)
    LLM_MODEL: str = ""
    LLM_TEMPERATURE: float = 0.7
    LLM_MAX_TOKENS: int = 1024      # Maximum length of one reply
    LLM_TIMEOUT_SECONDS: float = 60  # Maximum wait for one reply
    LLM_MAX_RETRIES: int = 1         # Extra attempts after a failed call

    MISTRAL_API_KEY: str = ""
    MISTRAL_ENDPOINT: str = "https://api.mistral.ai/v1"

    OLLAMA_BASE_URL: str = "http://localhost:11434"

    # ── Audio uploads ─────────────────────────────────────────────────────────
    # Persistent folder (mount a volume on it in Docker)
    AUDIO_STORAGE_DIR: str = "data/audio"
    AUDIO_MAX_BYTES: int = 10 * 1024 * 1024
    AUDIO_ALLOWED_TYPES_STR: str = "audio/webm,audio/ogg,audio/mpeg,audio/mp4,audio/wav,audio/x-wav"

    @property
    def AUDIO_ALLOWED_TYPES(self) -> set[str]:
        return {t.strip().lower() for t in self.AUDIO_ALLOWED_TYPES_STR.split(",") if t.strip()}

    # ── Background worker (app/worker.py) ─────────────────────────────────────
    WORKER_POLL_SECONDS: float = 2.0      # Wait between two polls when the queue is empty
    WORKER_STALE_SECONDS: int = 900       # A 'running' task older than this is retried (worker crashed)
    TASK_MAX_ATTEMPTS: int = 3            # Default attempts before a task is marked 'failed'

    # ── E-mail (worker "email" tasks). Empty SMTP_HOST → e-mail tasks fail with a clear error.
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""
    SMTP_STARTTLS: bool = True

    @model_validator(mode="after")
    def require_secret_key_in_production(self) -> "Settings":
        # A random key changes on every restart and differs between workers, which logs everyone out
        if self.APP_ENV == "production" and not self.SECRET_KEY:
            raise ValueError(
                "SECRET_KEY must be set when APP_ENV=production. "
                'Generate one with: python -c "import secrets; print(secrets.token_hex(32))"'
            )
        return self


settings = Settings()

# Outside production a missing key is tolerated (dev convenience): random per process.
SECRET_KEY_IS_RANDOM = not settings.SECRET_KEY
if SECRET_KEY_IS_RANDOM:
    settings.SECRET_KEY = secrets.token_hex(32)
