"""
Application configuration using Pydantic BaseSettings.
All secrets and environment-specific values are read from environment variables.
Never hardcode secrets here.

Typing: Python 3.11+ built-in generics (list[str] instead of List[str]).
"""

import secrets

from pydantic import field_validator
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

    # ── Database ──────────────────────────────────────────────────────────────
    DATABASE_URL: str = "postgresql://c2pct_user:c2pct_password@localhost:5432/c2pct_db"

    @field_validator("DATABASE_URL")
    @classmethod
    def strip_pgbouncer(cls, v: str) -> str:
        """Remove ?pgbouncer=true parameter as psycopg2 does not support it."""
        return v.replace("?pgbouncer=true", "").replace("&pgbouncer=true", "")

    # ── Redis ─────────────────────────────────────────────────────────────────
    REDIS_URL: str = "redis://localhost:6379/0"

    # ── CORS ──────────────────────────────────────────────────────────────────
    # Comma-separated list of allowed origins.
    ALLOWED_ORIGINS_STR: str = "http://localhost:3000,http://localhost:3001,http://localhost:3002"

    @property
    def ALLOWED_ORIGINS(self) -> list[str]:
        return [origin.strip() for origin in self.ALLOWED_ORIGINS_STR.split(",")]

    # ── JWT Auth ──────────────────────────────────────────────────────────────
    # IMPORTANT: Set SECRET_KEY to a strong random value in production via env var.
    # Generate one with: python -c "import secrets; print(secrets.token_hex(32))"
    SECRET_KEY: str = ""  # Unset → random per process (dev only; see SECRET_KEY_IS_RANDOM)
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    # ── LLM / Multi-Agent ────────────────────────────────────────────────────
    LLM_TEMPERATURE: float = 0.7

    # Development: Ollama + Gemma2 (local, free)
    OLLAMA_MODEL: str = "gemma2:2b"
    OLLAMA_BASE_URL: str = "http://localhost:11434"

    # Staging: Groq (cloud, free tier, very fast)
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-120b"  # Works with SystemMessage-only calls on this key

    # Production: Google Gemini (cloud, paid)
    GOOGLE_API_KEY: str = ""
    LLM_MODEL: str = "gemini-2.0-flash"


settings = Settings()

# A random key changes on every restart and differs between workers, which logs everyone out.
SECRET_KEY_IS_RANDOM = not settings.SECRET_KEY
if SECRET_KEY_IS_RANDOM:
    settings.SECRET_KEY = secrets.token_hex(32)
