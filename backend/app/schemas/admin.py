from typing import Any
from pydantic import BaseModel

class OverviewStatsResponse(BaseModel):
    total_sessions: int
    total_participants: int
    avg_session_duration_minutes: float
    sessions_by_mode: dict[str, int]
    participants_by_discipline: dict[str, int]
    participants_by_country: dict[str, int]
    
    # Phase 5 additions
    phase_stats: dict[str, Any]
    confidence_delta: float
    cognitive_insights: list[dict[str, Any]]



# ─── User management (admin CRUD) ─────────────────────────────────────────────

import uuid
from datetime import datetime

from pydantic import EmailStr, Field, field_validator

from app.db.models import UserRole
from app.schemas.auth import DemographicProfile, RegisterRequest

ROLE_CHOICES = frozenset(r.value for r in UserRole)


def _validate_role(v: str | None) -> str | None:
    if v is not None and v not in ROLE_CHOICES:
        raise ValueError(f"role must be one of {sorted(ROLE_CHOICES)}")
    return v


class AdminUserCreate(RegisterRequest):
    """Request body for POST /api/admin/users — registration fields plus a role."""

    role: str = Field(default=UserRole.PARTICIPANT.value)

    @field_validator("role")
    @classmethod
    def validate_role(cls, v: str) -> str:
        return _validate_role(v)


class AdminUserUpdate(DemographicProfile):
    """
    Request body for PATCH /api/admin/users/{id}.
    Only fields present in the payload are applied; send null to clear a demographic field.
    """

    email: EmailStr | None = None
    password: str | None = Field(default=None, min_length=8)
    role: str | None = None

    @field_validator("role")
    @classmethod
    def validate_role(cls, v: str | None) -> str | None:
        return _validate_role(v)

    @field_validator("email")
    @classmethod
    def normalise_email(cls, v: str | None) -> str | None:
        return v.strip().lower() if v is not None else v


class AdminUserOut(BaseModel):
    """
    User row as seen by admins. Deliberately skips DemographicProfile's validators
    so legacy rows with out-of-range values still list instead of 500-ing.
    """

    id: uuid.UUID
    email: str
    role: str
    discipline: str | None
    niveau_etude: str | None
    experience_ia: str | None
    experience_recherche: str | None
    pays: str | None
    langue: str | None
    created_at: datetime
    session_count: int = 0

    model_config = {"from_attributes": True}
