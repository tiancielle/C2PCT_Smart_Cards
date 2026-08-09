import json
import logging
import uuid
from typing import AsyncGenerator

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from langchain_core.messages import HumanMessage

from app.api.deps import DbDep
from app.db import crud
from app.schemas.ai import CoachRequest
from app.agents.graph import compiled_graph

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sessions", tags=["AI Stream"])


async def generate_coach_stream(session_id: uuid.UUID, payload: CoachRequest, db: DbDep) -> AsyncGenerator[str, None]:
    """
    Async generator that streams LangGraph events to the client as SSE.
    """
    session = crud.get_session(db, session_id)
    if session is None:
        yield f"data: {json.dumps({'error': 'Session not found'})}\n\n"
        return

    if session.completed_at is not None:
        yield f"data: {json.dumps({'error': 'Session is already completed'})}\n\n"
        return

    # Save interaction incrementally
    crud.add_interaction(db, session, payload.interaction)

    answer = payload.interaction.user_answer or ""
    phase = payload.interaction.phase
    card_question = payload.interaction.card_id  # card_id serves as context in early phases

    initial_state = {
        "messages": [HumanMessage(content=answer)],
        "c2pct_phase": phase,
        "user_answer": answer,
        "card_question": str(card_question) if card_question else "",
        "selected_cards": [],
        "session_metadata": {
            "session_id": str(session_id),
            "scenario_type": getattr(session, "scenario_type", "worst_case"),
        },
        "route_to": "",
    }

    try:
        # We use astream_events with version="v2" to get token-by-token streaming
        # from the underlying ChatModel.
        async for event in compiled_graph.astream_events(initial_state, version="v2"):
            kind = event["event"]
            name = event.get("name", "")
            
            # Identify the agent currently speaking based on the node name.
            # In our graph, the nodes are "facilitator", "coach", "creativity".
            # The LLM model name might be ChatOllama or ChatGoogleGenerativeAI, 
            # but we can check if it's a ChatModel event and attach the last known node.
            
            if kind == "on_chat_model_stream":
                chunk = event["data"]["chunk"]
                content = chunk.content
                if content:
                    # To map back to the agent type, we can look at the tags.
                    # LangGraph automatically tags events with the node name!
                    tags = event.get("tags", [])
                    agent_type = "coach" # default
                    if "langsmith:creativity" in tags or "creativity" in tags:
                        agent_type = "creativity"
                    elif "langsmith:facilitator" in tags or "facilitator" in tags:
                        agent_type = "facilitator"
                    elif "langsmith:coach" in tags or "coach" in tags:
                        agent_type = "coach"
                    
                    # Yield SSE payload
                    payload_data = json.dumps({"agent": agent_type, "delta": content})
                    yield f"data: {payload_data}\n\n"
                    
        # Send a final [DONE] event
        yield "data: [DONE]\n\n"

    except Exception as e:
        logger.error(f"LangGraph streaming error: {e}")
        error_payload = json.dumps({"agent": "coach", "delta": "\n\n*(Erreur de connexion à l'IA, veuillez réessayer)*"})
        yield f"data: {error_payload}\n\n"
        yield "data: [DONE]\n\n"


@router.post(
    "/{session_id}/coach/stream",
    summary="Stream AI Coach feedback using Server-Sent Events",
    description="Streams token-by-token LLM output, including active agent metadata.",
)
async def get_coaching_feedback_stream(
    session_id: uuid.UUID,
    payload: CoachRequest,
    db: DbDep,
):
    """
    Returns a StreamingResponse formatted as SSE.
    """
    return StreamingResponse(
        generate_coach_stream(session_id, payload, db),
        media_type="text/event-stream",
    )
