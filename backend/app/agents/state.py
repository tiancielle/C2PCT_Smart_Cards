"""
AgentState — Shared state definition for the C2PCT multi-agent graph.

This TypedDict flows through every node in the LangGraph pipeline.
Each node reads what it needs and returns a partial update.
"""

from __future__ import annotations

from typing import Annotated, TypedDict

from langchain_core.messages import BaseMessage
from langgraph.graph.message import add_messages


class AgentState(TypedDict):
    """Shared state flowing through the C2PCT agent graph."""

    # ── Conversation history (managed by LangGraph's add_messages reducer) ──
    messages: Annotated[list[BaseMessage], add_messages]

    # ── C2PCT Context ────────────────────────────────────────────────────────
    c2pct_phase: str           # Current phase: understand, decompose, structure, ...
    user_answer: str           # The user's latest answer text
    card_question: str         # The card question being addressed
    selected_cards: list[str]  # Card IDs drawn so far in this session

    # ── Session Metadata ─────────────────────────────────────────────────────
    session_metadata: dict     # user profile, scenario_type, etc.

    # ── Routing (set by Facilitator) ─────────────────────────────────────────
    route_to: str              # "coach" | "creativity" — which specialist to invoke
