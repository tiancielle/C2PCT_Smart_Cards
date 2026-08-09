from typing import Any
from pydantic import BaseModel

class OverviewStatsResponse(BaseModel):
    total_sessions: int
    total_participants: int
    avg_session_duration_minutes: float
    sessions_by_mode: dict[str, int]
    participants_by_discipline: dict[str, int]
    participants_by_country: dict[str, int]
    
    # Phase 5 additions
    phase_stats: dict[str, Any]
    confidence_delta: float
    cognitive_insights: list[dict[str, Any]]

