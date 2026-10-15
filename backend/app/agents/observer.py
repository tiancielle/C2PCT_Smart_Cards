"""
Observer Agent — silently analyzes a completed session to extract cognitive indicators.
"""

import json
import logging
import uuid
from datetime import datetime, timezone

from sqlalchemy.orm import Session as DbSession
from langchain_core.messages import SystemMessage, HumanMessage

from app.db.models import Session, CognitiveEvent
from app.agents.llm import get_llm

logger = logging.getLogger(__name__)


OBSERVER_SYSTEM = """You are an expert in cognitive sciences specializing in learning traces analysis.
Your mission is to analyze the history of a C2PCT problem-solving session to extract cognitive indicators usable by researchers.

Here is what you must look for:
1. **Strategies employed**: Did the user use Guess & Test, Make a Drawing, Work Backwards, Decomposition, etc.?
2. **Cognitive biases**: Was there a confirmation bias, functional fixedness, or jumping to conclusions?
3. **Resolution dynamics**: Did the user get stuck for a long time (stagnation), make a leap forward (breakthrough), or iterate methodically?

You must respond ONLY with a JSON array in this precise format (nothing else, no markdown):
[
  {
    "event_type": "strategy_detected" | "bias_detected" | "stagnation" | "breakthrough",
    "phase": "understand" | "decompose" | "structure" | "transfer_generalize" | "communicate" | "evaluate_improve" | "metacognition",
    "indicator_key": "snake_case_name",
    "indicator_value": "Description of what happened and why you think so.",
    "confidence": 0.9
  }
]
"""

def run_observer(session_id: uuid.UUID, db: DbSession) -> None:
    """
    Run the Observer agent on a completed session and save the extracted cognitive events.
    This function should be called asynchronously or as a fire-and-forget background task.
    """
    session = db.query(Session).filter(Session.id == session_id).first()
    if not session or not session.card_sequence:
        logger.warning(f"Observer: Session {session_id} not found or has no interactions.")
        return

    # Answers only (individual + group); skip evaluations and the saved synthesis
    interactions = [i for i in session.card_sequence if not i.get("type") or i.get("type") == "group_card"]
    
    # Check if we already ran the observer for this session
    existing_events = db.query(CognitiveEvent).filter(CognitiveEvent.session_id == session_id).count()
    if existing_events > 0:
        logger.info(f"Observer already ran for session {session_id}.")
        return

    # Build the prompt payload
    prompt_payload = json.dumps({
        "scenario_type": session.scenario_type,
        "mode": session.mode,
        "pre_confidence": session.pre_confidence,
        "post_confidence": session.post_confidence,
        "interactions": [
            {
                "phase": inter.get("phase"),
                "card_id": inter.get("card_id"),
                "time_spent_seconds": inter.get("time_spent_seconds"),
                "action_taken": inter.get("action_taken"),
                "user_answer": inter.get("user_answer"),
                "rating": inter.get("rating"),
            }
            for inter in interactions
        ]
    }, indent=2)

    llm = get_llm()
    events_data = []
    
    if llm is None:
        # No made-up indicators: they would be indistinguishable from real ones in research data
        logger.info("Observer: No LLM configured, skipping analysis.")
        return
    else:
        try:
            response = llm.invoke([
                SystemMessage(content=OBSERVER_SYSTEM),
                HumanMessage(content=prompt_payload),
            ])
            
            content = response.content.strip()
            # Handle markdown-wrapped JSON
            if content.startswith("```"):
                content = content.split("```")[1]
                if content.startswith("json"):
                    content = content[4:]
                content = content.strip()
                
            events_data = json.loads(content)
            logger.info(f"Observer: Extracted {len(events_data)} events via LLM.")
        except Exception as e:
            logger.error(f"Observer LLM error: {e}")
            events_data = []

    # Insert events into DB
    for data in events_data:
        try:
            event = CognitiveEvent(
                session_id=session.id,
                event_type=data.get("event_type", "unknown"),
                phase=data.get("phase"),
                indicator_key=data.get("indicator_key", "unknown"),
                indicator_value=data.get("indicator_value"),
                confidence=float(data.get("confidence", 0.5)),
            )
            db.add(event)
        except Exception as e:
            logger.error(f"Observer: failed to parse event {data}: {e}")

    try:
        db.commit()
        logger.info(f"Observer successfully saved {len(events_data)} events for session {session_id}.")
    except Exception as e:
        db.rollback()
        logger.error(f"Observer DB commit failed: {e}")


def run_observer_in_background(session_id: uuid.UUID) -> None:
    """BackgroundTasks entry point: the request's DB session is closed by the time this runs."""
    from app.db.database import get_session_local
    db = get_session_local()()
    try:
        run_observer(session_id, db)
    except Exception as e:
        logger.error(f"Observer failed for session {session_id}: {e}")
    finally:
        db.close()
