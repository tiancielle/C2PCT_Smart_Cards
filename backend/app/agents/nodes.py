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
    GROUP_SUMMARY_SYSTEM,
    COACH_SYSTEM,
    CREATIVITY_SYSTEM,
    PHASE_LABELS_EN,
    language_name,
)
from app.agents.llm import get_llm
from app.db.models import AgentConversation, AgentMessage

logger = logging.getLogger(__name__)


# ─── Helpers ──────────────────────────────────────────────────────────────────

# Static replies used only when no LLM is configured, in the user's UI language
FALLBACKS = {
    "en": {
        "facilitator": "Welcome to the {phase} phase. Focus on the goals of this step.",
        "coach": "To make good use of the **{strategy}** strategy, which part of the problem could you apply it to first?",
        "creativity": "If you had to solve this problem backwards, where would you start?",
        "continue": "Could you develop that idea a little further?",
    },
    "fr": {
        "facilitator": "Bienvenue dans la phase : {phase}. Concentrez-vous sur les objectifs de cette étape.",
        "coach": "Pour bien utiliser la stratégie **{strategy}**, à quelle partie du problème pourriez-vous l'appliquer en premier ?",
        "creativity": "Si vous deviez résoudre ce problème à l'envers, par où commenceriez-vous ?",
        "continue": "Pouvez-vous développer cette idée un peu plus ?",
    },
    "es": {
        "facilitator": "Bienvenido a la fase {phase}. Concéntrate en los objetivos de esta etapa.",
        "coach": "Para aprovechar la estrategia **{strategy}**, ¿a qué parte del problema podrías aplicarla primero?",
        "creativity": "Si tuvieras que resolver este problema al revés, ¿por dónde empezarías?",
        "continue": "¿Podrías desarrollar un poco más esa idea?",
    },
    "ar": {
        "facilitator": "مرحبًا بك في مرحلة {phase}. ركّز على أهداف هذه الخطوة.",
        "coach": "لاستخدام استراتيجية **{strategy}** جيدًا، على أي جزء من المشكلة يمكنك تطبيقها أولًا؟",
        "creativity": "لو كان عليك حل هذه المشكلة بشكل معكوس، من أين ستبدأ؟",
        "continue": "هل يمكنك تطوير هذه الفكرة أكثر قليلًا؟",
    },
}


def _fallback(locale: str | None, key: str, **kwargs) -> str:
    return FALLBACKS.get((locale or "en")[:2], FALLBACKS["en"])[key].format(**kwargs)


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


# ─── Group summary (single-shot) ──────────────────────────────────────────────

async def generate_group_summary(history: list[dict], locale: str = "en") -> str:
    """Summarize a group session from its card-by-card shared answers."""
    entries = [h for h in history if (h.get("answer") or "").strip() or (h.get("justification") or "").strip()]
    if not entries:
        return "The group has not written any shared answers yet."

    llm = get_llm()
    if llm is None:
        logger.warning("generate_group_summary: LLM is None (check LLM_PROVIDER and API keys). Returning static fallback.")
        return "AI summary is unavailable right now. The group's answers are saved in the session data."

    transcript = "\n\n".join(
        f"[{PHASE_LABELS_EN.get(h.get('phase'), h.get('phase'))}]\n"
        f"Answer: {h.get('answer') or '-'}\nJustification: {h.get('justification') or '-'}"
        for h in entries
    )
    try:
        system = GROUP_SUMMARY_SYSTEM.format(language=language_name(locale))
        response = await llm.ainvoke([SystemMessage(content=system), HumanMessage(content=transcript)])
        return response.content
    except Exception as e:
        logger.error(f"Group summary LLM call FAILED: {type(e).__name__}: {e}", exc_info=True)
        raise RuntimeError(f"LLM call failed in generate_group_summary: {e}") from e


# ─── Facilitator (single-shot) ────────────────────────────────────────────────

async def generate_facilitator_message(current_phase: str, locale: str = "en") -> str:
    """Generate a welcoming message for a new phase."""
    llm = get_llm()
    if llm is None:
        logger.warning(
            "generate_facilitator_message: LLM is None (check LLM_PROVIDER and API keys). "
            "Returning static fallback."
        )
        return _fallback(locale, "facilitator", phase=PHASE_LABELS_EN.get(current_phase, current_phase))

    phase_label = PHASE_LABELS_EN.get(current_phase, current_phase)
    system_prompt = FACILITATOR_SYSTEM.format(c2pct_phase=phase_label, language=language_name(locale))

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        logger.info(f"Facilitator LLM call succeeded for phase={current_phase}, length={len(response.content)}")
        return response.content
    except Exception as e:
        logger.error(
            f"Facilitator LLM call FAILED for phase={current_phase}: "
            f"{type(e).__name__}: {e}",
            exc_info=True,
        )
        raise RuntimeError(f"LLM call failed in generate_facilitator_message: {e}") from e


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
            user_answer=context.get("user_answer") or "No answer yet.",
            history=history_text,
            language=language_name(context.get("locale")),
        )
    else:  # creativity
        system_prompt = CREATIVITY_SYSTEM.format(
            c2pct_phase=phase_label,
            card_text=context.get("card_text", ""),
            history=history_text,
            language=language_name(context.get("locale")),
        )

    # 3. Call LLM
    llm = get_llm()
    if llm is None:
        logger.warning(
            f"start_agent_conversation: LLM is None (LLM_PROVIDER={_get_provider()!r}, "
            "check API keys). Returning static fallback."
        )
        fallback = _fallback(context.get("locale"), agent_type, strategy=context.get("strategy_name", ""))
        _save_message(db, conv.id, "assistant", fallback)
        return str(conv.id), fallback

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        first_question = response.content
        logger.info(
            f"start_agent_conversation LLM call succeeded: "
            f"agent_type={agent_type}, phase={c2pct_phase}, length={len(first_question)}"
        )
    except Exception as e:
        logger.error(
            f"start_agent_conversation LLM call FAILED — "
            f"agent_type={agent_type}, phase={c2pct_phase}: "
            f"{type(e).__name__}: {e}",
            exc_info=True,
        )
        raise RuntimeError(f"LLM call failed in start_agent_conversation: {e}") from e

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
            user_answer=conv.context.get("user_answer") or "No answer yet.",
            history=history_text,
            language=language_name(conv.context.get("locale")),
        )
    else:  # creativity
        system_prompt = CREATIVITY_SYSTEM.format(
            c2pct_phase=phase_label,
            card_text=conv.context.get("card_text", ""),
            history=history_text,
            language=language_name(conv.context.get("locale")),
        )

    # 5. Call LLM
    llm = get_llm()
    if llm is None:
        logger.warning(
            f"continue_agent_conversation: LLM is None (LLM_PROVIDER={_get_provider()!r}, "
            "check API keys). Returning static fallback."
        )
        fallback = _fallback(conv.context.get("locale"), "continue")
        _save_message(db, conversation_id, "assistant", fallback)
        return fallback

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        next_question = response.content
        logger.info(
            f"continue_agent_conversation LLM call succeeded: "
            f"conversation_id={conversation_id}, length={len(next_question)}"
        )
    except Exception as e:
        logger.error(
            f"continue_agent_conversation LLM call FAILED — "
            f"conversation_id={conversation_id}: "
            f"{type(e).__name__}: {e}",
            exc_info=True,
        )
        raise RuntimeError(f"LLM call failed in continue_agent_conversation: {e}") from e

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


# ─── Private helpers ──────────────────────────────────────────────────────────

def _get_provider() -> str:
    """Return the configured LLM_PROVIDER for logging (avoids circular imports)."""
    try:
        from app.core.config import settings
        return settings.LLM_PROVIDER
    except Exception:
        return "unknown"
