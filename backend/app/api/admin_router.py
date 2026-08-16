import io
from fastapi import APIRouter, status, Response
from sqlalchemy import select, func
import pandas as pd

from app.api.deps import AdminUser, DbDep
from app.db.models import Session, User, SessionParticipants, CognitiveEvent
from app.schemas.admin import OverviewStatsResponse

router = APIRouter(prefix="/api/admin", tags=["Admin"])

@router.get("/stats/overview", response_model=OverviewStatsResponse)
def get_overview_stats(admin: AdminUser, db: DbDep):
    # Total sessions
    total_sessions = db.scalar(select(func.count(Session.id))) or 0
    
    # Total users
    total_participants = db.scalar(select(func.count(User.id))) or 0
    
    # Mode distribution
    sessions_by_mode = {}
    mode_counts = db.execute(
        select(Session.mode, func.count(Session.id)).group_by(Session.mode)
    ).all()
    for mode, count in mode_counts:
        sessions_by_mode[mode] = count
        
    # Discipline distribution
    participants_by_discipline = {}
    discipline_counts = db.execute(
        select(User.discipline, func.count(User.id))
        .where(User.discipline.is_not(None))
        .group_by(User.discipline)
    ).all()
    for disc, count in discipline_counts:
        if disc:
            participants_by_discipline[disc] = count
            
    # Country distribution
    participants_by_country = {}
    country_counts = db.execute(
        select(User.pays, func.count(User.id))
        .where(User.pays.is_not(None))
        .group_by(User.pays)
    ).all()
    for country, count in country_counts:
        if country:
            participants_by_country[country] = count

    # Avg duration (completed sessions)
    avg_dur = db.execute(
        select(func.avg(
            func.extract('epoch', Session.completed_at) - func.extract('epoch', Session.created_at)
        ))
        .where(Session.completed_at.is_not(None))
    ).scalar() or 0.0
    
    avg_minutes = float(avg_dur) / 60.0

    # Phase 5: Confidence Delta
    conf_data = db.execute(
        select(Session.pre_confidence, Session.post_confidence)
        .where(Session.pre_confidence.is_not(None), Session.post_confidence.is_not(None))
    ).all()
    
    total_delta = sum(post - pre for pre, post in conf_data)
    confidence_delta = total_delta / len(conf_data) if conf_data else 0.0

    # Phase 5: Phase Stats (flattening JSONB card_sequence)
    # We iterate over completed sessions to aggregate stats per phase
    phase_stats: dict[str, dict] = {}
    completed_sessions = db.scalars(select(Session).where(Session.completed_at.is_not(None))).all()
    
    for s in completed_sessions:
        if not s.card_sequence: continue
        for inter in s.card_sequence:
            phase = inter.get("phase")
            if not phase: continue
            
            if phase not in phase_stats:
                phase_stats[phase] = {"total_time": 0, "total_rating": 0, "count": 0, "rated_count": 0}
                
            phase_stats[phase]["count"] += 1
            phase_stats[phase]["total_time"] += inter.get("time_spent_seconds") or 0
            
            rating = inter.get("rating")
            if rating in ("like", "dislike"):
                phase_stats[phase]["total_rating"] += (1 if rating == "like" else 0)
                phase_stats[phase]["rated_count"] += 1

    # Format phase_stats
    formatted_phase_stats = {}
    for phase, p_data in phase_stats.items():
        count = p_data["count"]
        rated = p_data["rated_count"]
        formatted_phase_stats[phase] = {
            "avg_time_seconds": p_data["total_time"] / count if count > 0 else 0,
            "avg_rating": p_data["total_rating"] / rated if rated > 0 else 0,
            "count": count
        }

    # Phase 5: Cognitive Insights
    cognitive_events = db.execute(
        select(CognitiveEvent)
        .order_by(CognitiveEvent.created_at.desc())
        .limit(20)
    ).scalars().all()
    
    insights = [
        {
            "event_type": ev.event_type,
            "phase": ev.phase,
            "indicator_key": ev.indicator_key,
            "indicator_value": ev.indicator_value,
            "confidence": ev.confidence,
            "session_id": str(ev.session_id)
        }
        for ev in cognitive_events
    ]

    return OverviewStatsResponse(
        total_sessions=total_sessions,
        total_participants=total_participants,
        avg_session_duration_minutes=round(avg_minutes, 2),
        sessions_by_mode=sessions_by_mode,
        participants_by_discipline=participants_by_discipline,
        participants_by_country=participants_by_country,
        phase_stats=formatted_phase_stats,
        confidence_delta=round(confidence_delta, 2),
        cognitive_insights=insights
    )

def _build_export_dataframe(db: DbDep) -> pd.DataFrame:
    # Flatten the JSONB data into a pandas dataframe
    sessions = db.scalars(select(Session).where(Session.completed_at.is_not(None))).all()
    
    rows = []
    for s in sessions:
        interactions = s.card_sequence or []
        for i, inter in enumerate(interactions):
            row = {
                "session_id": str(s.id),
                "mode": s.mode,
                "user_id": str(s.user_id) if s.user_id else "anonymous",
                "created_at": s.created_at.replace(tzinfo=None) if s.created_at else None,
                "completed_at": s.completed_at.replace(tzinfo=None) if s.completed_at else None,
                "interaction_index": i,
                "card_id": inter.get("card_id"),
                "phase": inter.get("phase"),
                "rating": inter.get("rating"),
                "action_taken": inter.get("action_taken"),
                "time_spent_seconds": inter.get("time_spent_seconds"),
                "user_answer": inter.get("user_answer"),
            }
            rows.append(row)
            
    return pd.DataFrame(rows)


@router.get("/export/csv")
def export_csv(admin: AdminUser, db: DbDep):
    df = _build_export_dataframe(db)
    csv_data = df.to_csv(index=False)
    
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=c2pct_sessions_export.csv"}
    )

@router.get("/export/excel")
def export_excel(admin: AdminUser, db: DbDep):
    df = _build_export_dataframe(db)
    
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, sheet_name='Interactions', index=False)
        
    output.seek(0)
    
    return Response(
        content=output.read(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=c2pct_sessions_export.xlsx"}
    )
