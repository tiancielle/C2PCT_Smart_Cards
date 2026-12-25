"""
Updated SQLAlchemy ORM models for the C2PCT Card Deck — Phase 2.

New tables: User, Workshop, SessionParticipants.
Updated:    Session — adds user_id, workshop_id, mode, status (all nullable/optional
            so existing anonymous MVP rows remain valid).

Rules (from Guidelines.md):
  - NEVER alter the schema manually; use Alembic migrations.
  - JSONB for the card_sequence column so interaction data is flexible.
  - No raw SQL — strictly ORM methods.

Typing convention: Python 3.11+ built-in union syntax (X | None).
"""

import enum
import json
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy import types as sa_types
from sqlalchemy.dialects.postgresql import JSONB as PG_JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


# ─── Portable Column Types ─────────────────────────────────────────────────────
# These TypeDecorators delegate to native PG types on PostgreSQL,
# and fall back to SQLite-compatible types in tests (no code changes needed).

class PortableUUID(sa_types.TypeDecorator):  # type: ignore[type-arg]
    """UUID stored as native UUID on PostgreSQL, as Text on SQLite."""
    impl = sa_types.Text
    cache_ok = True

    def load_dialect_impl(self, dialect: Any) -> Any:
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_UUID(as_uuid=True))
        return dialect.type_descriptor(sa_types.Text())

    def process_bind_param(self, value: Any, dialect: Any) -> Any:
        if value is None:
            return None
        return str(value) if dialect.name != "postgresql" else value

    def process_result_value(self, value: Any, dialect: Any) -> uuid.UUID | None:
        if value is None:
            return None
        if isinstance(value, uuid.UUID):
            return value
        return uuid.UUID(str(value))


class PortableJSONB(sa_types.TypeDecorator):  # type: ignore[type-arg]
    """JSONB on PostgreSQL, JSON-serialised Text on SQLite."""
    impl = sa_types.Text
    cache_ok = True

    def load_dialect_impl(self, dialect: Any) -> Any:
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_JSONB())
        return dialect.type_descriptor(sa_types.Text())

    def process_bind_param(self, value: Any, dialect: Any) -> Any:
        if value is None:
            return None
        if dialect.name != "postgresql":
            return json.dumps(value)
        return value

    def process_result_value(self, value: Any, dialect: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, str):
            return json.loads(value)
        return value


# ─── Enums ────────────────────────────────────────────────────────────────────

class CardPhase(str, enum.Enum):
    """The C2PCT methodology phases a card can belong to."""
    # 7 Decks from design.html
    UNDERSTAND = "understand"
    DECOMPOSE = "decompose"
    STRUCTURE = "structure"
    TRANSFER_GENERALIZE = "transfer_generalize"
    COMMUNICATE = "communicate"
    EVALUATE_IMPROVE = "evaluate_improve"
    METACOGNITION = "metacognition"


class UserRole(str, enum.Enum):
    """User roles for access control."""
    PARTICIPANT = "participant"
    TEACHER = "teacher"
    ADMIN = "admin"


class SessionMode(str, enum.Enum):
    """Whether the session is individual or group-based."""
    INDIVIDUAL = "individual"
    GROUP = "group"


class SessionStatus(str, enum.Enum):
    """Lifecycle status of a session."""
    ACTIVE = "active"
    COMPLETED = "completed"


class ScenarioType(str, enum.Enum):
    """Scenario type for the Worst-Case / Best-Case workflow."""
    WORST_CASE = "worst_case"
    BEST_CASE = "best_case"


# ─── Card Model ───────────────────────────────────────────────────────────────

class Card(Base):
    """
    Represents a single C2PCT methodology card.
    Cards are seeded at startup and are read-only during normal operation.
    """

    __tablename__ = "cards"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    phase: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        index=True,
        comment="The C2PCT phase this card belongs to.",
    )
    question_text: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="The prompt/question displayed to the user on the card.",
    )
    translations: Mapped[dict | None] = mapped_column(
        PortableJSONB(),
        nullable=True,
        comment="JSON object of translations for question_text, e.g. {'fr': '...', 'es': '...'}",
    )
    fos_type: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        index=True,
        comment="Specific field of study for the card (null for generalized).",
    )
    order_in_phase: Mapped[int] = mapped_column(
        nullable=False,
        default=0,
        comment="Display order within the phase (0-indexed).",
    )

    # ── Rich Card Content (Phase 10) ──────────────────────────────────────────
    context: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Background context explaining when and why to use this card.",
    )
    example: Mapped[dict | None] = mapped_column(
        PortableJSONB(),
        nullable=True,
        comment="Per-discipline example text. Keys: 'generalized', 'student', 'teacher', 'researcher', etc.",
    )
    situation: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Typical situation or scenario where this card applies.",
    )
    use_the_card_to_ask: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Suggested follow-up questions to ask when using this card.",
    )
    possible_outcomes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="What the user might discover or produce after working with this card.",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def __repr__(self) -> str:
        return f"<Card id={self.id} phase={self.phase} order={self.order_in_phase}>"



# ─── User Model ───────────────────────────────────────────────────────────────

class User(Base):
    """
    Registered user with demographic profile for scientific analysis.
    Passwords are stored as bcrypt hashes — never plaintext.
    """

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    email: Mapped[str] = mapped_column(
        String(320),
        unique=True,
        nullable=False,
        index=True,
        comment="User's email address (login identifier).",
    )
    hashed_password: Mapped[str] = mapped_column(
        String(256),
        nullable=False,
        comment="bcrypt hash of the user's password.",
    )
    # ── Demographic profile (for research segmentation) ──────────────────────
    discipline: Mapped[str | None] = mapped_column(
        String(128),
        nullable=True,
        comment="Specific field of study for the user profile.",
    )
    niveau_etude: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        comment="Highest education level (e.g. 'Bachelor', 'Master', 'PhD').",
    )
    experience_ia: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        comment="Self-reported AI experience level (e.g. 'None', 'Beginner', 'Expert').",
    )
    experience_recherche: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        comment="Self-reported research experience level.",
    )
    pays: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        comment="ISO 3166-1 alpha-2 country code (e.g. 'FR', 'US', 'MA').",
    )
    langue: Mapped[str | None] = mapped_column(
        String(8),
        nullable=True,
        comment="Preferred language ISO code (e.g. 'fr', 'en', 'ar').",
    )
    role: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=UserRole.PARTICIPANT.value,
        comment="Access role: 'participant', 'teacher', or 'admin'.",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    # ── Relationships ─────────────────────────────────────────────────────────
    sessions: Mapped[list["Session"]] = relationship("Session", back_populates="user")
    workshops_administered: Mapped[list["Workshop"]] = relationship(
        "Workshop", back_populates="admin"
    )
    workshops_joined: Mapped[list["WorkshopParticipant"]] = relationship(
        "WorkshopParticipant", back_populates="user", cascade="all, delete-orphan"
    )
    # Teacher ↔ Student links
    students_taught: Mapped[list["TeacherStudent"]] = relationship(
        "TeacherStudent",
        foreign_keys="TeacherStudent.teacher_id",
        back_populates="teacher",
        cascade="all, delete-orphan",
    )
    teachers: Mapped[list["TeacherStudent"]] = relationship(
        "TeacherStudent",
        foreign_keys="TeacherStudent.student_id",
        back_populates="student",
        cascade="all, delete-orphan",
    )

    def __repr__(self) -> str:
        return f"<User id={self.id} email={self.email} role={self.role}>"


# ─── Workshop Model ───────────────────────────────────────────────────────────

class Workshop(Base):
    """
    A named workshop session administered by a user with the 'admin' role.
    Groups of 4–6 participants join under a single workshop.
    """

    __tablename__ = "workshops"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    nom: Mapped[str] = mapped_column(
        String(256),
        nullable=False,
        comment="Human-readable workshop name.",
    )
    admin_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
        comment="The User who created and administers this workshop.",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    # ── Relationships ─────────────────────────────────────────────────────────
    admin: Mapped["User"] = relationship("User", back_populates="workshops_administered")
    sessions: Mapped[list["Session"]] = relationship("Session", back_populates="workshop")
    participants: Mapped[list["WorkshopParticipant"]] = relationship(
        "WorkshopParticipant", back_populates="workshop", cascade="all, delete-orphan"
    )
    invitations: Mapped[list["WorkshopInvitation"]] = relationship(
        "WorkshopInvitation", back_populates="workshop", cascade="all, delete-orphan"
    )

    def __repr__(self) -> str:
        return f"<Workshop id={self.id} nom={self.nom}>"


# ─── WorkshopParticipant Join Table ───────────────────────────────────────────

class WorkshopParticipant(Base):
    """
    Links users permanently to a Workshop as a team member.
    """

    __tablename__ = "workshop_participants"

    workshop_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("workshops.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    workshop: Mapped["Workshop"] = relationship("Workshop", back_populates="participants")
    user: Mapped["User"] = relationship("User", back_populates="workshops_joined")


# ─── WorkshopInvitation Model ─────────────────────────────────────────────────

class WorkshopInvitation(Base):
    """
    Pending invitations sent via email to join a workshop.
    """

    __tablename__ = "workshop_invitations"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    workshop_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("workshops.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    email: Mapped[str] = mapped_column(
        String(320),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending",  # pending, accepted, rejected
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    workshop: Mapped["Workshop"] = relationship("Workshop", back_populates="invitations")


# ─── Session Model ────────────────────────────────────────────────────────────

class Session(Base):
    """
    Represents a user session — anonymous (MVP) or authenticated (Phase 2).

    card_sequence (JSONB):
        Stores the full chronological list of card interactions as a JSON array.
        Each element conforms to the CardInteraction Pydantic schema.
        Using JSONB keeps the relational schema stable even as new interaction
        fields are added during data collection.

    Backwards compatibility:
        user_id and workshop_id are nullable so that existing anonymous
        session rows (created before authentication was added) remain valid.
    """

    __tablename__ = "sessions"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
        comment="Anonymous or authenticated session identifier.",
    )
    # ── Phase 2 additions (nullable for backwards compat) ─────────────────────
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        PortableUUID(),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
        comment="Owning user (null for legacy anonymous sessions).",
    )
    workshop_id: Mapped[uuid.UUID | None] = mapped_column(
        PortableUUID(),
        ForeignKey("workshops.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
        comment="Workshop this session belongs to (null for individual sessions).",
    )
    mode: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=SessionMode.INDIVIDUAL.value,
        comment="Session mode: 'individual' or 'group'.",
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=SessionStatus.ACTIVE.value,
        comment="Lifecycle status: 'active' or 'completed'.",
    )
    scenario_type: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
        default=None,
        comment="Scenario type: 'worst_case' or 'best_case' (null for standard sessions).",
    )
    transition_reflection: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        default=None,
        comment="User reflection between worst-case and best-case rounds.",
    )
    # ── Original Phase 1 columns ──────────────────────────────────────────────
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        comment="UTC timestamp when the session was initialized.",
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
        comment="UTC timestamp when the session was completed.",
    )
    card_sequence: Mapped[Any | None] = mapped_column(
        PortableJSONB(),
        nullable=True,
        default=None,
        comment=(
            "JSONB array of card interactions. "
            "Each element: {card_id, action, rating, user_answer, user_questions, "
            "ai_synthesis, perceived_difficulty, time_spent_seconds}."
        ),
    )

    # ── Pre-session Evaluation ─────────────────────────────────────────────────
    pre_confidence: Mapped[float | None] = mapped_column(
        nullable=True,
        default=None,
        comment="Self-reported confidence BEFORE session (0–10 scale).",
    )

    # ── Post-session Evaluation ────────────────────────────────────────────────
    post_confidence: Mapped[float | None] = mapped_column(
        nullable=True,
        default=None,
        comment="Self-reported confidence AFTER session (0–10 scale).",
    )
    post_satisfaction: Mapped[float | None] = mapped_column(
        nullable=True,
        default=None,
        comment="Self-reported satisfaction AFTER session (0–10 scale).",
    )
    post_cognitive_load: Mapped[float | None] = mapped_column(
        nullable=True,
        default=None,
        comment="Self-reported cognitive load AFTER session (0–10 scale).",
    )

    # ── Relationships ─────────────────────────────────────────────────────────
    user: Mapped["User | None"] = relationship("User", back_populates="sessions")
    workshop: Mapped["Workshop | None"] = relationship("Workshop", back_populates="sessions")
    participants: Mapped[list["SessionParticipants"]] = relationship(
        "SessionParticipants", back_populates="session", cascade="all, delete-orphan"
    )
    audio_recordings: Mapped[list["AudioRecording"]] = relationship(
        "AudioRecording", back_populates="session", cascade="all, delete-orphan"
    )
    cognitive_events: Mapped[list["CognitiveEvent"]] = relationship(
        "CognitiveEvent", back_populates="session", cascade="all, delete-orphan"
    )

    def __repr__(self) -> str:
        return f"<Session id={self.id} mode={self.mode} status={self.status}>"


# ─── SessionParticipants Join Table ───────────────────────────────────────────

class SessionParticipants(Base):
    """
    Many-to-many join table linking users to group sessions.
    Allows 4–6 participants per group session.
    """

    __tablename__ = "session_participants"

    session_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        primary_key=True,
        comment="The group session.",
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        comment="The participant user.",
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        comment="When this user joined the session.",
    )

    # ── Relationships ─────────────────────────────────────────────────────────
    session: Mapped["Session"] = relationship("Session", back_populates="participants")
    user: Mapped["User"] = relationship("User")

    def __repr__(self) -> str:
        return f"<SessionParticipant session={self.session_id} user={self.user_id}>"


# ─── AudioRecording Model ─────────────────────────────────────────────────────

class AudioRecording(Base):
    """
    Stores metadata for an audio recording captured during a session.
    The raw audio file lives in Supabase Storage (or local filesystem in dev).
    Transcription and AI summary are written back once processing is complete.
    """

    __tablename__ = "audio_recordings"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
        comment="Session this recording belongs to.",
    )
    file_path: Mapped[str | None] = mapped_column(
        String(512),
        nullable=True,
        comment="Path / URL to the stored audio file.",
    )
    duration_seconds: Mapped[float | None] = mapped_column(
        nullable=True,
        comment="Duration of the audio recording in seconds.",
    )
    transcription: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Full text transcription (from Gemini / Whisper).",
    )
    summary: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="AI-generated summary of the recording content.",
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending",  # pending, processing, done, error
        comment="Processing pipeline status.",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    session: Mapped["Session"] = relationship("Session", back_populates="audio_recordings")

    def __repr__(self) -> str:
        return f"<AudioRecording id={self.id} session={self.session_id} status={self.status}>"


# ─── CognitiveEvent Model (Phase 5 — Observer Agent) ─────────────────────────

class CognitiveEvent(Base):
    """
    Structured cognitive indicators extracted by the Observer Agent.
    These are never shown to the user — they feed the scientific dashboard.
    """

    __tablename__ = "cognitive_events"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
        comment="Session this event was extracted from.",
    )
    event_type: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        comment="Type: strategy_detected, bias_detected, stagnation, breakthrough.",
    )
    phase: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        comment="C2PCT phase where the event occurred.",
    )
    indicator_key: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
        comment="Machine-readable key: e.g. guess_and_test, confirmation_bias.",
    )
    indicator_value: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Human-readable description of the finding.",
    )
    confidence: Mapped[float] = mapped_column(
        nullable=False,
        default=0.5,
        comment="Observer's confidence in this detection (0.0–1.0).",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    session: Mapped["Session"] = relationship("Session", back_populates="cognitive_events")

    def __repr__(self) -> str:
        return f"<CognitiveEvent id={self.id} type={self.event_type} key={self.indicator_key}>"


# ─── Agent Conversations ────────────────────────────────────────────────────────

class AgentConversation(Base):
    """
    Stores a single multi-turn Socratic dialogue between a user and an AI agent
    (Coach or Creativity). Each row represents one coaching session.
    Linked to the authenticated user and their C2PCT session for research traceability.
    """

    __tablename__ = "agent_conversations"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
        comment="The authenticated user who initiated this conversation.",
    )
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        PortableUUID(),
        ForeignKey("sessions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
        comment="The C2PCT session this coaching was requested from.",
    )
    agent_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        comment="'coach' or 'creativity'",
    )
    c2pct_phase: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        comment="The C2PCT phase the user was in when they started this conversation.",
    )
    context: Mapped[dict] = mapped_column(
        PortableJSONB(),
        nullable=False,
        default=dict,
        comment="Agent-specific context: {strategy_name} for coach, {card_text} for creativity.",
    )
    concluded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
        comment="Set when the user clicks 'Got it now'. NULL means still in progress.",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    # ── Relationships ─────────────────────────────────────────────────────────
    messages: Mapped[list["AgentMessage"]] = relationship(
        "AgentMessage", back_populates="conversation", cascade="all, delete-orphan",
        order_by="AgentMessage.created_at"
    )
    user: Mapped["User"] = relationship("User")

    def __repr__(self) -> str:
        return f"<AgentConversation id={self.id} agent={self.agent_type} phase={self.c2pct_phase}>"


class AgentMessage(Base):
    """
    A single message (turn) in an AgentConversation.
    role='human' for user messages, role='assistant' for agent responses.
    """

    __tablename__ = "agent_messages"

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("agent_conversations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        comment="'human' or 'assistant'",
    )
    content: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="The message text content.",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    # ── Relationships ─────────────────────────────────────────────────────────
    conversation: Mapped["AgentConversation"] = relationship(
        "AgentConversation", back_populates="messages"
    )

    def __repr__(self) -> str:
        return f"<AgentMessage id={self.id} role={self.role}>"


# ─── TeacherStudent Junction Table ───────────────────────────────────────────

class TeacherStudent(Base):
    """
    Links a teacher (User with role='teacher') to the students they supervise.
    Used to scope the teacher dashboard: teachers see ONLY their students' data.
    """

    __tablename__ = "teacher_students"

    teacher_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,  # ix_teacher_students_teacher_id, created by b1e2f3a4c5d6
        comment="The teacher user.",
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,  # ix_teacher_students_student_id, created by b1e2f3a4c5d6
        comment="The student user.",
    )
    linked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        comment="When the teacher–student link was created.",
    )
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="pending",
        server_default="accepted",
        comment="'pending' until the student accepts the teacher's invite, then 'accepted'.",
    )

    # ── Relationships ─────────────────────────────────────────────────────────
    teacher: Mapped["User"] = relationship(
        "User",
        foreign_keys=[teacher_id],
        back_populates="students_taught",
    )
    student: Mapped["User"] = relationship(
        "User",
        foreign_keys=[student_id],
        back_populates="teachers",
    )

    def __repr__(self) -> str:
        return f"<TeacherStudent teacher={self.teacher_id} student={self.student_id}>"


# ─── BackgroundTask Model ─────────────────────────────────────────────────────

class BackgroundTask(Base):
    """
    A unit of work for the worker process (app/worker.py): Observer analysis,
    e-mails, … The API only inserts rows; the worker claims them with
    SELECT … FOR UPDATE SKIP LOCKED, so several workers never run the same task.
    """

    __tablename__ = "background_tasks"
    __table_args__ = (
        Index("ix_background_tasks_status_run_after", "status", "run_after"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        primary_key=True,
        default=uuid.uuid4,
    )
    kind: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        comment="Task type, e.g. 'observer' or 'email' (see app/worker.py HANDLERS).",
    )
    payload: Mapped[dict] = mapped_column(
        PortableJSONB(),
        nullable=False,
        default=dict,
        comment="JSON arguments for the task handler.",
    )
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="pending",
        comment="'pending', 'running', 'done' or 'failed'.",
    )
    attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        comment="How many times the worker has started this task.",
    )
    max_attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=3,
        comment="After this many failed attempts the task is marked 'failed'.",
    )
    run_after: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        comment="The task is not picked up before this time (delays and retry backoff).",
    )
    locked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        comment="When a worker claimed the task (status 'running').",
    )
    last_error: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Error message of the last failed attempt.",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    def __repr__(self) -> str:
        return f"<BackgroundTask id={self.id} kind={self.kind} status={self.status}>"


# ─── GroupSessionState Model ──────────────────────────────────────────────────

class GroupSessionState(Base):
    """
    Live state of a group session (phase, card, stage, shared answer, votes,
    presence, chat, facilitator messages), written on every change by
    app/core/group_state.py so a backend restart loses nothing. Deleted once the
    session is finished and everyone has left (the answers themselves are in
    sessions.card_sequence).
    """

    __tablename__ = "group_session_states"

    session_id: Mapped[uuid.UUID] = mapped_column(
        PortableUUID(),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        primary_key=True,
        comment="The group session this live state belongs to.",
    )
    state: Mapped[dict] = mapped_column(
        PortableJSONB(),
        nullable=False,
        comment="Server-held session state (see app/core/group_state.new_state).",
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        comment="Last change; states idle for more than 24 h are dropped at startup.",
    )
