from pydantic import BaseModel, Field


class FacilitatorRequest(BaseModel):
    current_phase: str
    locale: str = "en"  # UI language; older clients omit it

class FacilitatorResponse(BaseModel):
    message: str


# ─── Single-shot (kept for Facilitator backwards compat) ─────────────────────

class CoachRequest(BaseModel):
    current_phase: str
    strategy_name: str
    user_answer: str | None = None

class CoachResponse(BaseModel):
    message: str


class CreativityRequest(BaseModel):
    current_phase: str
    card_text: str

class CreativityResponse(BaseModel):
    message: str


# ─── Multi-turn Socratic Conversation ─────────────────────────────────────────

class ConversationStartRequest(BaseModel):
    """Start a new coaching or creativity conversation."""
    agent_type: str = Field(..., pattern="^(coach|creativity)$")
    c2pct_phase: str
    session_id: str | None = None
    # context varies by agent:
    #  - coach:      {"strategy_name": "...", "user_answer": "..."}
    #  - creativity: {"card_text": "..."}
    context: dict


class ConversationStartResponse(BaseModel):
    """Returns the new conversation ID and the agent's first Socratic question."""
    conversation_id: str
    message: str


class ConversationReplyRequest(BaseModel):
    """Send a user message and receive the agent's next Socratic question."""
    user_message: str


class ConversationReplyResponse(BaseModel):
    """The agent's follow-up question."""
    message: str


class MessageOut(BaseModel):
    """A single message in a conversation, for history display."""
    role: str
    content: str


class ConversationHistoryResponse(BaseModel):
    """Full conversation history for a given conversation_id."""
    conversation_id: str
    agent_type: str
    c2pct_phase: str
    concluded: bool
    messages: list[MessageOut]
