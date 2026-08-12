"""
LangGraph node functions for the C2PCT multi-agent graph.

Each node takes the full AgentState, calls the LLM with the appropriate
system prompt, and returns a partial state update.
"""

import logging
from langchain_core.messages import SystemMessage, HumanMessage

from app.agents.prompts import (
    FACILITATOR_SYSTEM,
    COACH_SYSTEM,
    CREATIVITY_SYSTEM,
    PHASE_LABELS_EN,
)
from app.agents.llm import get_llm

logger = logging.getLogger(__name__)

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

async def generate_coach_message(current_phase: str, strategy_name: str, user_answer: str | None) -> str:
    """Generate targeted advice based on a selected strategy."""
    llm = get_llm()
    if llm is None:
        return f"Vous avez choisi la stratégie **{strategy_name}**. Essayez de l'appliquer à votre réflexion actuelle pour débloquer la situation."

    phase_label = PHASE_LABELS_EN.get(current_phase, current_phase)
    system_prompt = COACH_SYSTEM.format(
        c2pct_phase=phase_label,
        strategy_name=strategy_name,
        user_answer=user_answer or "Aucune réponse pour le moment."
    )

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        return response.content
    except Exception as e:
        logger.error(f"Coach node error: {e}")
        return f"Une erreur est survenue, mais la stratégie **{strategy_name}** reste un excellent choix. Prenez du recul et essayez de l'appliquer."

async def generate_creativity_message(current_phase: str, card_text: str) -> str:
    """Generate creative alternatives for a specific card."""
    llm = get_llm()
    if llm is None:
        return "Avez-vous pensé à aborder ce problème sous un angle complètement opposé ? Parfois, inverser la situation révèle la solution."

    phase_label = PHASE_LABELS_EN.get(current_phase, current_phase)
    system_prompt = CREATIVITY_SYSTEM.format(
        c2pct_phase=phase_label,
        card_text=card_text
    )

    try:
        response = await llm.ainvoke([SystemMessage(content=system_prompt)])
        return response.content
    except Exception as e:
        logger.error(f"Creativity node error: {e}")
        return "L'innovation naît de la contrainte. Que feriez-vous si vous n'aviez qu'une minute pour résoudre cette carte ?"
