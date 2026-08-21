"""
Agent node functions for the C2PCT multi-agent system.

Facilitator: single-shot welcome message.
Coach / Creativity: multi-turn Socratic dialogue persisted in the database.
"""

import logging
import uuid
from datetime import datetime, timezone

from langchain_core.messages import SystemMessage, HumanMessage, AIMessage
from sqlalchemy.orm import Session as DBSession

from app.agents.prompts import (
    FACILITATOR_SYSTEM,
    COACH_SYSTEM,
    CREATIVITY_SYSTEM,
    PHASE_LABELS_EN,
)
from app.agents.llm import get_llm
from app.db.models import AgentConversation, AgentMessage

logger = logging.getLogger(__name__)


# ─── Helpers ──────────────────────────────────────────────────────────────────

def _build_history_text(messages: list[AgentMessage]) -> str:
    """Format past messages into a readable block for prompt injection."""
    if not messages:
        return "(No previous messages — this is the start of the conversation.)"
    lines = []
    for m in messages:
        prefix = "User" if m.role == "human" else "Coach"
        lines.append(f"**{prefix}**: {m.content}")
    return "\n\n".join(lines)


def _save_message(db: DBSession, conversation_id: uuid.UUID, role: str, content: str) -> AgentMessage:
    """Persist a message to the database."""
    msg = AgentMessage(
        conversation_id=conversation_id,
        role=role,
        content=content,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)
    return msg


# ─── Facilitator (single-shot) ────────────────────────────────────────────────

async def generate_facilitator_message(current_phase: str) -> str:
    """Generate a welcoming message for a new phase."""
    llm = get_llm()
    if llm is None:
        return f"Bienvenue dans la phase : {PHASE_LABELS_EN.get(current_phase, current_phase)}. Concentrez-vous sur les objectifs de cette étape."

    phase_label = PHASE_LABELS_EN.get(current_phase, current_phase)
    system_prompt = FACILITATOR_SYSTEM.format(c2pct_phase=phase_label)

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        return response.content
    except Exception as e:
        logger.error(f"Facilitator node error: {e}")
        return "Prenez un instant pour lire les objectifs de cette nouvelle phase."


# ─── Coach & Creativity: Multi-turn Socratic conversation  ─────────────────────

async def start_agent_conversation(
    db: DBSession,
    user_id: uuid.UUID,
    agent_type: str,
    c2pct_phase: str,
    context: dict,
    session_id: uuid.UUID | None = None,
) -> tuple[str, str]:
    """
    Start a new Socratic coaching conversation.
    Returns (conversation_id, first_question).
    """
    # 1. Create the conversation record
    conv = AgentConversation(
        user_id=user_id,
        session_id=session_id,
        agent_type=agent_type,
        c2pct_phase=c2pct_phase,
        context=context,
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)

    # 2. Build the opening prompt
    phase_label = PHASE_LABELS_EN.get(c2pct_phase, c2pct_phase)
    history_text = "(No previous messages — this is the start of the conversation.)"

    if agent_type == "coach":
        system_prompt = COACH_SYSTEM.format(
            c2pct_phase=phase_label,
            strategy_name=context.get("strategy_name", ""),
            user_answer=context.get("user_answer") or "Aucune réponse pour le moment.",
            history=history_text,
        )
    else:  # creativity
        system_prompt = CREATIVITY_SYSTEM.format(
            c2pct_phase=phase_label,
            card_text=context.get("card_text", ""),
            history=history_text,
        )

    # 3. Call LLM
    llm = get_llm()
    if llm is None:
        fallback = (
            f"Pour bien utiliser la stratégie **{context.get('strategy_name', '')}**, "
            "à quelle partie du problème pourriez-vous l'appliquer en premier ?"
            if agent_type == "coach"
            else "Si vous deviez résoudre ce problème à l'envers, par où commenceriez-vous ?"
        )
        _save_message(db, conv.id, "assistant", fallback)
        return str(conv.id), fallback

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        first_question = response.content
    except Exception as e:
        logger.error(f"start_agent_conversation error: {e}")
        first_question = "Qu'est-ce qui vous semble le plus difficile dans cette étape pour le moment ?"

    # 4. Save the first question
    _save_message(db, conv.id, "assistant", first_question)

    return str(conv.id), first_question


async def continue_agent_conversation(
    db: DBSession,
    conversation_id: uuid.UUID,
    user_message: str,
) -> str:
    """
    Continue a Socratic conversation: save user message, get next agent question.
    Returns the agent's next question.
    """
    # 1. Load conversation
    conv = db.get(AgentConversation, conversation_id)
    if conv is None:
        raise ValueError(f"Conversation {conversation_id} not found")

    # 2. Save user message
    _save_message(db, conversation_id, "human", user_message)

    # 3. Reload all messages (including the one we just saved)
    db.refresh(conv)
    history_text = _build_history_text(conv.messages)

    # 4. Build prompt with full history
    phase_label = PHASE_LABELS_EN.get(conv.c2pct_phase, conv.c2pct_phase)

    if conv.agent_type == "coach":
        system_prompt = COACH_SYSTEM.format(
            c2pct_phase=phase_label,
            strategy_name=conv.context.get("strategy_name", ""),
            user_answer=conv.context.get("user_answer") or "Aucune réponse initiale.",
            history=history_text,
        )
    else:  # creativity
        system_prompt = CREATIVITY_SYSTEM.format(
            c2pct_phase=phase_label,
            card_text=conv.context.get("card_text", ""),
            history=history_text,
        )

    # 5. Call LLM
    llm = get_llm()
    if llm is None:
        fallback = "Pouvez-vous développer cette idée un peu plus ?"
        _save_message(db, conversation_id, "assistant", fallback)
        return fallback

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        next_question = response.content
    except Exception as e:
        logger.error(f"continue_agent_conversation error: {e}")
        next_question = "Intéressant ! Et si vous abordez cela sous un angle différent, que se passerait-il ?"

    # 6. Save agent question
    _save_message(db, conversation_id, "assistant", next_question)
    return next_question


def conclude_agent_conversation(db: DBSession, conversation_id: uuid.UUID) -> None:
    """Mark a conversation as concluded when the user clicks 'Got it now'."""
    conv = db.get(AgentConversation, conversation_id)
    if conv is None:
        raise ValueError(f"Conversation {conversation_id} not found")

    conv.concluded_at = datetime.now(timezone.utc)
    db.commit()
