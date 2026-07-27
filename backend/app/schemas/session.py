"""
Pydantic schemas for session-related API payloads.

All data written into the JSONB `card_sequence` column MUST be validated
through these schemas first (Guidelines.md §1 — JSONB Usage).

Typing convention: Python 3.11+ built-in union syntax (X | None).
"""

import enum
import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator


# ─── Shared Enums ─────────────────────────────────────────────────────────────

class RatingEnum(str, enum.Enum):
    """User's rating of a card's usefulness."""
    LIKE = "like"
    DISLIKE = "dislike"
    NONE = "none"  # Card was shown but not rated (skipped or timed-out)


class ActionTakenEnum(str, enum.Enum):
    """The action the user took to leave a card."""
    NEXT_STEP = "next_step"      # Moved to the next C2PCT phase
    NEW_CARD = "new_card"        # Requested another card of the same phase
    COMPLETED = "completed"      # Final card — session finished


class CardPhaseEnum(str, enum.Enum):
    """Must mirror CardPhase in models.py."""
    PROBLEM_FOCUSED = "problem_focused"
    SOLUTION_FOCUSED = "solution_focused"
    CONTINUOUS_DEVELOPMENT = "continuous_development"


# ─── Card Interaction (element of card_sequence JSONB array) ──────────────────

class CardInteraction(BaseModel):
    """
    Represents a single card interaction recorded on the frontend.
    An ordered list of these is sent to POST /api/sessions/{id}/complete
    and stored as-is in the JSONB column.
    """

    card_id: uuid.UUID = Field(..., description="UUID of the card that was shown.")
    phase: CardPhaseEnum = Field(..., description="The C2PCT phase this card belongs to.")
    rating: RatingEnum = Field(
        default=RatingEnum.NONE,
        description="User's like/dislike rating, or 'none' if not rated.",
    )
    action_taken: ActionTakenEnum = Field(
        ..., description="The action that caused the user to leave this card."
    )
    timestamp: datetime = Field(
        ..., description="ISO 8601 UTC timestamp when the interaction was recorded."
    )
    time_spent_seconds: int = Field(
        ...,
        ge=0,
        description="Seconds the card was visible before the user acted (cognitive load proxy).",
    )
    user_answer: str | None = Field(
        default=None,
        description="The user's free-text response to the card question. None if left blank.",
    )

    @field_validator("time_spent_seconds")
    @classmethod
    def time_must_be_non_negative(cls, v: int) -> int:
        if v < 0:
            raise ValueError("time_spent_seconds cannot be negative.")
        return v


# ─── Request / Response schemas ───────────────────────────────────────────────

class SessionCreateResponse(BaseModel):
    """Returned by POST /api/sessions — gives the frontend an anonymous session_id."""

    session_id: uuid.UUID = Field(..., description="Anonymous UUID for this session.")
    created_at: datetime = Field(..., description="UTC timestamp of session creation.")


class CompleteSessionRequest(BaseModel):
    """Request body for POST /api/sessions/{session_id}/complete."""

    interactions: list[CardInteraction] = Field(
        ...,
        min_length=1,
        description="Ordered list of all card interactions from this session.",
    )


class CompleteSessionResponse(BaseModel):
    """Response body for POST /api/sessions/{session_id}/complete."""

    session_id: uuid.UUID
    completed_at: datetime
    interaction_count: int = Field(
        ..., description="Number of interactions stored in the JSONB column."
    )


# ─── Card response schemas ─────────────────────────────────────────────────────

class CardOut(BaseModel):
    """Serialized representation of a Card returned by GET /api/cards."""

    id: uuid.UUID
    phase: CardPhaseEnum
    question_text: str
    order_in_phase: int

    model_config = {"from_attributes": True}


class CardsGroupedByPhase(BaseModel):
    """Response shape for GET /api/cards — cards pre-grouped by phase."""

    problem_focused: list[CardOut] = Field(default_factory=list)
    solution_focused: list[CardOut] = Field(default_factory=list)
    continuous_development: list[CardOut] = Field(default_factory=list)
