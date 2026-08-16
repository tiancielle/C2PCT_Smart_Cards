"""
Pydantic schemas for authentication — register, login, token, and user output.

Validation rules:
  - email is normalised to lowercase on ingestion.
  - password must be at least 8 characters.
  - All demographic fields are optional strings to avoid breaking clients
    that do not yet supply them.
  - Standardised enums for pays (ISO-3166-1 alpha-2) and langue (IETF BCP-47)
    are validated but left as str for flexibility.

Typing: Python 3.11+ built-in union syntax (X | None).
"""

import re
import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator


# ─── Shared demographic sub-schema ────────────────────────────────────────────

NIVEAU_ETUDE_CHOICES = frozenset({
    "high_school", "bachelor", "master", "phd", "other"
})
EXPERIENCE_LEVEL_CHOICES = frozenset({
    "none", "beginner", "intermediate", "advanced", "expert"
})
FOS_CHOICES = frozenset({
    "students", "teachers", "researchers", "instructional designers", "organisations", "decision makers"
})
LANGUE_CHOICES = frozenset({"fr", "en", "es", "ar"})


class DemographicProfile(BaseModel):
    """Shared demographic fields used by both registration and user output."""

    discipline: str | None = Field(
        default=None,
        description="Specific field of study. One of: students, teachers, researchers, instructional designers, organisations, decision makers.",
    )
    niveau_etude: str | None = Field(
        default=None,
        description="Highest education level. One of: high_school, bachelor, master, phd, other.",
    )
    experience_ia: str | None = Field(
        default=None,
        description="Self-reported AI experience. One of: none, beginner, intermediate, advanced, expert.",
    )
    experience_recherche: str | None = Field(
        default=None,
        description="Self-reported research experience. One of: none, beginner, intermediate, advanced, expert.",
    )
    pays: str | None = Field(
        default=None,
        max_length=2,
        description="ISO 3166-1 alpha-2 country code (e.g. 'FR', 'US').",
    )
    langue: str | None = Field(
        default=None,
        description="Preferred UI language. One of: fr, en, es, ar.",
    )

    @field_validator("discipline")
    @classmethod
    def validate_fos(cls, v: str | None) -> str | None:
        if v is not None and v not in FOS_CHOICES:
            raise ValueError(f"discipline must be one of {sorted(FOS_CHOICES)}")
        return v

    @field_validator("experience_ia", "experience_recherche")
    @classmethod
    def validate_experience(cls, v: str | None) -> str | None:
        if v is not None and v not in EXPERIENCE_LEVEL_CHOICES:
            raise ValueError(f"experience level must be one of {sorted(EXPERIENCE_LEVEL_CHOICES)}")
        return v

    @field_validator("pays")
    @classmethod
    def validate_pays(cls, v: str | None) -> str | None:
        if v is not None:
            v = v.upper()
            if not re.fullmatch(r"[A-Z]{2}", v):
                raise ValueError("pays must be a valid ISO 3166-1 alpha-2 code (e.g. 'FR')")
        return v

    @field_validator("langue")
    @classmethod
    def validate_langue(cls, v: str | None) -> str | None:
        if v is not None and v not in LANGUE_CHOICES:
            raise ValueError(f"langue must be one of {sorted(LANGUE_CHOICES)}")
        return v


# ─── Request schemas ──────────────────────────────────────────────────────────

class RegisterRequest(DemographicProfile):
    """Request body for POST /auth/register."""

    email: EmailStr = Field(..., description="User's email address (login identifier).")
    password: str = Field(
        ...,
        min_length=8,
        description="Plaintext password — hashed server-side before storage.",
    )

    @field_validator("email")
    @classmethod
    def normalise_email(cls, v: str) -> str:
        return v.strip().lower()


class LoginRequest(BaseModel):
    """Request body for POST /auth/login."""

    email: EmailStr = Field(..., description="Registered email address.")
    password: str = Field(..., description="Plaintext password.")

    @field_validator("email")
    @classmethod
    def normalise_email(cls, v: str) -> str:
        return v.strip().lower()


# ─── Response schemas ─────────────────────────────────────────────────────────

class TokenResponse(BaseModel):
    """Returned by /auth/register and /auth/login on success."""

    access_token: str = Field(..., description="Signed JWT access token.")
    token_type: str = Field(default="bearer")
    expires_in: int = Field(..., description="Token lifetime in seconds.")


class UserOut(DemographicProfile):
    """Public user representation — never exposes hashed_password."""

    id: uuid.UUID
    email: str
    role: str
    created_at: datetime

    model_config = {"from_attributes": True}
