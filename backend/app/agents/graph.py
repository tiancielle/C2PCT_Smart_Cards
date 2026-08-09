"""
C2PCT Multi-Agent Graph — LangGraph StateGraph definition.

Graph structure:
    START → facilitator → conditional_edge → (coach | creativity) → END

The Facilitator reads the user's answer + context and sets `route_to`.
The conditional edge dispatches to the appropriate specialist.
"""

from __future__ import annotations

import logging

from langgraph.graph import StateGraph, END

from app.agents.state import AgentState
from app.agents.nodes import facilitator_node, coach_node, creativity_node

logger = logging.getLogger(__name__)


def _route_after_facilitator(state: AgentState) -> str:
    """Read the facilitator's routing decision from state."""
    route = state.get("route_to", "coach")
    if route not in ("coach", "creativity"):
        return "coach"
    return route


def build_graph() -> StateGraph:
    """Construct the C2PCT agent graph (uncompiled)."""
    graph = StateGraph(AgentState)

    # ── Add nodes ────────────────────────────────────────────────────────────
    graph.add_node("facilitator", facilitator_node)
    graph.add_node("coach", coach_node)
    graph.add_node("creativity", creativity_node)

    # ── Set entry point ──────────────────────────────────────────────────────
    graph.set_entry_point("facilitator")

    # ── Conditional edge: facilitator → (coach | creativity) ─────────────────
    graph.add_conditional_edges(
        "facilitator",
        _route_after_facilitator,
        {
            "coach": "coach",
            "creativity": "creativity",
        },
    )

    # ── Both specialists end the graph ───────────────────────────────────────
    graph.add_edge("coach", END)
    graph.add_edge("creativity", END)

    return graph


# Pre-compile the graph at module import time for reuse across requests.
compiled_graph = build_graph().compile()

logger.info("C2PCT multi-agent graph compiled successfully")
