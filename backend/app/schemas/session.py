"""
Pydantic schemas for session-related API payloads.

All data written into the JSONB `card_sequence` column MUST be validated
through these schemas first (Guidelines.md §1 — JSONB Usage).

Typing convention: Python 3.11+ built-in union syntax (X | None).
"""

import enum
import uuid
from datetime import datetime
from typing import Optional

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


class CardActionEnum(str, enum.Enum):
    """Whether the card was actively drawn or skipped."""
    DRAWN = "drawn"
    SKIPPED = "skipped"


class CardPhaseEnum(str, enum.Enum):
    """Must mirror CardPhase in models.py."""
    UNDERSTAND = "understand"
    DECOMPOSE = "decompose"
    STRUCTURE = "structure"
    TRANSFER_GENERALIZE = "transfer_generalize"
    COMMUNICATE = "communicate"
    EVALUATE_IMPROVE = "evaluate_improve"
    METACOGNITION = "metacognition"


# ─── Card Interaction (element of card_sequence JSONB array) ──────────────────

class CardInteraction(BaseModel):
    """
    Represents a single card interaction recorded on the frontend.
    An ordered list of these is sent to POST /api/sessions/{id}/complete
    and stored as-is in the JSONB column.
    """

    card_id: uuid.UUID = Field(..., description="UUID of the card that was shown.")
    phase: CardPhaseEnum = Field(..., description="The C2PCT phase this card belongs to.")
    action: CardActionEnum = Field(
        default=CardActionEnum.DRAWN,
        description="Whether the card was actively drawn or skipped.",
    )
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
        description="The user's free-text response to the card question.",
    )
    user_questions: str | None = Field(
        default=None,
        description="Questions the user formulated while exploring this card.",
    )
    question_text: str = Field(
        ...,
        description="The text of the card question.",
    )
    ai_synthesis: str | None = Field(
        default=None,
        description="AI coaching response stored alongside the interaction.",
    )
    user_id: uuid.UUID | None = Field(
        default=None,
        description="Set by the server on group sessions: which member this interaction belongs to.",
    )

    @field_validator("time_spent_seconds")
    @classmethod
    def time_must_be_non_negative(cls, v: int) -> int:
        if v < 0:
            raise ValueError("time_spent_seconds cannot be negative.")
        return v


# ─── Phase Evaluation (submitted at end of each phase) ─────────────────────────

class PhaseEvaluation(BaseModel):
    """Difficulty rating submitted at the end of each C2PCT phase."""
    phase: CardPhaseEnum
    perceived_difficulty: float = Field(
        ..., ge=0, le=10,
        description="Perceived difficulty for this phase (0=very easy, 10=very hard)."
    )


# ─── Request / Response schemas ───────────────────────────────────────────────

class SessionCreateRequest(BaseModel):
    """Optional request body for POST /api/sessions — captures pre-session confidence and scenario type."""
    pre_confidence: float | None = Field(
        default=None, ge=0, le=10,
        description="Self-reported confidence BEFORE starting (0–10).",
    )
    scenario_type: str | None = Field(
        default=None,
        description="Scenario type: 'worst_case' or 'best_case'.",
    )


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
    phase_evaluations: list[PhaseEvaluation] = Field(
        default_factory=list,
        description="Difficulty ratings submitted at the end of each phase.",
    )
    # Post-session evaluation
    post_confidence: float | None = Field(
        default=None, ge=0, le=10,
        description="Self-reported confidence AFTER session (0–10).",
    )
    post_satisfaction: float | None = Field(
        default=None, ge=0, le=10,
        description="Self-reported satisfaction AFTER session (0–10).",
    )
    post_cognitive_load: float | None = Field(
        default=None, ge=0, le=10,
        description="Self-reported cognitive load AFTER session (0–10).",
    )
    transition_reflection: str | None = Field(
        default=None,
        description="User reflection when transitioning between worst-case and best-case.",
    )


class CompleteSessionResponse(BaseModel):
    """Response body for POST /api/sessions/{session_id}/complete."""

    session_id: uuid.UUID
    completed_at: datetime | None  # None while a group session is still running
    interaction_count: int = Field(
        ..., description="Number of interactions stored in the JSONB column."
    )


class SessionResultsResponse(BaseModel):
    """Rich results for the /complete page — full session summary."""
    session_id: uuid.UUID
    mode: str
    created_at: datetime
    completed_at: datetime | None
    duration_minutes: float | None
    # Card stats
    total_cards: int
    cards_drawn: int
    cards_skipped: int
    liked_count: int
    # Evaluations
    pre_confidence: float | None
    post_confidence: float | None
    post_satisfaction: float | None
    post_cognitive_load: float | None
    phase_evaluations: list[PhaseEvaluation]
    # Interactions (for display)
    interactions: list[CardInteraction]
    # Group sessions only
    group_answers: list[dict] = Field(default_factory=list, description="The group's shared answer per card.")
    group_summary: str | None = None


# ─── Card response schemas ─────────────────────────────────────────────────────

class CardOut(BaseModel):
    """Serialized representation of a Card returned by GET /api/cards."""

    id: uuid.UUID
    phase: CardPhaseEnum
    question_text: str
    translations: dict | None = None
    order_in_phase: int
    fos_type: str | None = None
    # Rich content fields (Phase 10)
    context: str | None = None
    example: dict | None = None
    situation: str | None = None
    use_the_card_to_ask: str | None = None
    possible_outcomes: str | None = None
    # Resolved example for the current user's discipline (injected by API)
    resolved_example: str | None = None

    model_config = {"from_attributes": True}


class CardCreate(BaseModel):
    """Payload for creating a new card via POST /api/cards."""
    phase: CardPhaseEnum
    question_text: str
    translations: dict | None = None
    order_in_phase: int = 0
    fos_type: str | None = None
    context: str | None = None
    example: dict | None = None
    situation: str | None = None
    use_the_card_to_ask: str | None = None
    possible_outcomes: str | None = None


class CardUpdate(BaseModel):
    """Payload for updating an existing card via PUT /api/cards/{id}."""
    phase: CardPhaseEnum | None = None
    question_text: str | None = None
    translations: dict | None = None
    order_in_phase: int | None = None
    fos_type: str | None = None
    context: str | None = None
    example: dict | None = None
    situation: str | None = None
    use_the_card_to_ask: str | None = None
    possible_outcomes: str | None = None


class CardsGroupedByPhase(BaseModel):
    """Response shape for GET /api/cards — cards pre-grouped by phase."""

    understand: list[CardOut] = Field(default_factory=list)
    decompose: list[CardOut] = Field(default_factory=list)
    structure: list[CardOut] = Field(default_factory=list)
    transfer_generalize: list[CardOut] = Field(default_factory=list)
    communicate: list[CardOut] = Field(default_factory=list)
    evaluate_improve: list[CardOut] = Field(default_factory=list)
    metacognition: list[CardOut] = Field(default_factory=list)



# ─── Group Session Schemas ─────────────────────────────────────────────────────

class GroupSummaryResponse(BaseModel):
    """Returned by /api/groups/{group_id}/summary (POST generates and saves, GET reads)."""
    group_id: uuid.UUID
    ai_synthesis: str | None = Field(None, description="The saved collective summary, if any.")
