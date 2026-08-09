"""
LangGraph node functions for the C2PCT multi-agent graph.

Each node takes the full AgentState, calls the LLM with the appropriate
system prompt, and returns a partial state update.
"""

from __future__ import annotations

import json
import logging

from langchain_core.messages import AIMessage, SystemMessage, HumanMessage

from app.agents.state import AgentState
from app.agents.prompts import (
    FACILITATOR_SYSTEM,
    COACH_SYSTEM,
    CREATIVITY_SYSTEM,
    PHASE_LABELS_EN,
)
from app.agents.llm import get_llm

logger = logging.getLogger(__name__)


def _format_prompt(template: str, state: AgentState) -> str:
    """Inject state variables into a prompt template."""
    phase_label = PHASE_LABELS_EN.get(state["c2pct_phase"], state["c2pct_phase"])
    return template.format(
        c2pct_phase=phase_label,
        card_question=state.get("card_question", ""),
        user_answer=state.get("user_answer", ""),
    )


async def facilitator_node(state: AgentState) -> dict:
    """
    Facilitator (Supervisor) — analyzes the user's answer and decides
    which specialist agent should handle the response.

    Returns: partial state with `route_to` set to "coach" or "creativity".
    """
    llm = get_llm()
    if llm is None:
        # Fallback: default to coach when no LLM is available
        return {"route_to": "coach"}

    system_prompt = _format_prompt(FACILITATOR_SYSTEM, state)

    try:
        response = await llm.ainvoke([
            SystemMessage(content=system_prompt),
            HumanMessage(content=state.get("user_answer", "")),
        ])

        # Parse the JSON response
        content = response.content.strip()
        # Handle markdown-wrapped JSON (```json ... ```)
        if content.startswith("```"):
            content = content.split("```")[1]
            if content.startswith("json"):
                content = content[4:]
            content = content.strip()

        parsed = json.loads(content)
        route = parsed.get("route_to", "coach")

        if route not in ("coach", "creativity"):
            logger.warning(f"Facilitator returned invalid route: {route}, defaulting to coach")
            route = "coach"

        logger.info(f"Facilitator routed to: {route}")
        return {"route_to": route}

    except Exception as e:
        logger.error(f"Facilitator node error: {e}")
        return {"route_to": "coach"}


async def coach_node(state: AgentState) -> dict:
    """
    Coach Cognitif — provides structured feedback on the user's reasoning,
    identifies gaps, and recommends C2PCT strategies.
    """
    llm = get_llm()
    if llm is None:
        return {
            "messages": [AIMessage(content=_mock_coach_feedback(state), name="coach")],
        }

    system_prompt = _format_prompt(COACH_SYSTEM, state)

    try:
        response = await llm.ainvoke([
            SystemMessage(content=system_prompt),
            HumanMessage(content=state.get("user_answer", "")),
        ])
        response.name = "coach"
        return {"messages": [response]}

    except Exception as e:
        logger.error(f"Coach node error: {e}")
        return {
            "messages": [AIMessage(content=_mock_coach_feedback(state), name="coach")],
        }


async def creativity_node(state: AgentState) -> dict:
    """
    Agent Créativité — stimulates divergent thinking and proposes
    creative alternatives when the user's reasoning is too conventional.
    """
    llm = get_llm()
    if llm is None:
        return {
            "messages": [AIMessage(content=_mock_creativity_feedback(state), name="creativity")],
        }

    system_prompt = _format_prompt(CREATIVITY_SYSTEM, state)

    try:
        response = await llm.ainvoke([
            SystemMessage(content=system_prompt),
            HumanMessage(content=state.get("user_answer", "")),
        ])
        response.name = "creativity"
        return {"messages": [response]}

    except Exception as e:
        logger.error(f"Creativity node error: {e}")
        return {
            "messages": [AIMessage(content=_mock_creativity_feedback(state), name="creativity")],
        }


# ─── Mock fallbacks (used when no LLM is configured) ────────────────────────

def _mock_coach_feedback(state: AgentState) -> str:
    """Generate mock coaching feedback based on answer length and phase."""
    answer = state.get("user_answer", "")
    phase = state.get("c2pct_phase", "")
    word_count = len(answer.split())

    if word_count == 0:
        return (
            "Take a moment to write down your thoughts. "
            "Even a rough first idea can reveal important paths."
        )
    elif word_count < 10:
        return (
            "Good start! Try to deepen your reasoning. "
            "The « Guess and Test » strategy might help: "
            "formulate an hypothesis and test it systematically."
        )
    else:
        phase_tips = {
            "understand": (
                "Good problem analysis. Have you identified all the constraints? "
                "Try the « Simplify the Problem » strategy to isolate the essentials."
            ),
            "decompose": (
                "Solid decomposition. How does each sub-part interact with the others? "
                "The « Make a Drawing » strategy could clarify dependencies."
            ),
            "structure": (
                "Good structuring. Have you considered extreme cases? "
                "The « Consider Extreme Cases » strategy strengthens robustness."
            ),
        }
        return phase_tips.get(
            phase,
            "Deep reflection. How could you apply "
            "this learning to a similar problem in another domain?"
        )


def _mock_creativity_feedback(state: AgentState) -> str:
    """Generate mock creativity feedback."""
    return (
        "What if you approached the problem backwards? "
        "Imagine the ideal solution already exists — "
        "what characteristics would it have? "
        "This inversion technique can open up surprising perspectives."
    )
