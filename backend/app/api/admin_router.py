import io
import uuid

from fastapi import APIRouter, HTTPException, status, Response
from sqlalchemy import select, func, delete
import pandas as pd

from app.api.deps import AdminUser, DbDep
from app.core.security import get_password_hash
from app.db.crud_auth import get_user_by_email, get_user_by_id
from app.db.models import Session, User, CognitiveEvent, TeacherStudent
from app.api.export import build_export_dataframe
from app.schemas.admin import OverviewStatsResponse, AdminUserCreate, AdminUserUpdate, AdminUserOut

router = APIRouter(prefix="/api/admin", tags=["Admin"])

@router.get("/stats/overview", response_model=OverviewStatsResponse)
def get_overview_stats(admin: AdminUser, db: DbDep):
    # Total sessions
    total_sessions = db.scalar(select(func.count(Session.id))) or 0
    
    # Total users
    total_participants = db.scalar(select(func.count(User.id)).where(User.role == "participant")) or 0
    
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
            if inter.get("type"): continue  # phase_evaluation / group_card are not answers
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

@router.get("/export/csv")
def export_csv(admin: AdminUser, db: DbDep):
    df = build_export_dataframe(db)
    csv_data = df.to_csv(index=False)
    
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=c2pct_sessions_export.csv"}
    )

@router.get("/export/excel")
def export_excel(admin: AdminUser, db: DbDep):
    df = build_export_dataframe(db)
    
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, sheet_name='Interactions', index=False)
        
    output.seek(0)
    
    return Response(
        content=output.read(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=c2pct_sessions_export.xlsx"}
    )


# ─── User management ──────────────────────────────────────────────────────────

def _user_out(db: DbDep, user: User) -> AdminUserOut:
    count = db.scalar(select(func.count(Session.id)).where(Session.user_id == user.id)) or 0
    return AdminUserOut.model_validate(user).model_copy(update={"session_count": count})


def _get_user_or_404(db: DbDep, user_id: uuid.UUID) -> User:
    user = get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return user


@router.get("/users", response_model=list[AdminUserOut])
def list_users(admin: AdminUser, db: DbDep, q: str | None = None, role: str | None = None):
    session_counts = (
        select(Session.user_id, func.count(Session.id).label("n"))
        .group_by(Session.user_id)
        .subquery()
    )
    stmt = (
        select(User, func.coalesce(session_counts.c.n, 0))
        .outerjoin(session_counts, session_counts.c.user_id == User.id)
        .order_by(User.created_at.desc())
    )
    if q:
        stmt = stmt.where(User.email.ilike(f"%{q.strip().lower()}%"))
    if role:
        stmt = stmt.where(User.role == role)

    return [
        AdminUserOut.model_validate(user).model_copy(update={"session_count": n})
        for user, n in db.execute(stmt).all()
    ]


@router.get("/users/{user_id}", response_model=AdminUserOut)
def get_user(user_id: uuid.UUID, admin: AdminUser, db: DbDep):
    return _user_out(db, _get_user_or_404(db, user_id))


@router.post("/users", response_model=AdminUserOut, status_code=status.HTTP_201_CREATED)
def create_user(payload: AdminUserCreate, admin: AdminUser, db: DbDep):
    if get_user_by_email(db, payload.email):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered.")

    user = User(
        id=uuid.uuid4(),
        email=payload.email,
        hashed_password=get_password_hash(payload.password),
        discipline=payload.discipline,
        niveau_etude=payload.niveau_etude,
        experience_ia=payload.experience_ia,
        experience_recherche=payload.experience_recherche,
        pays=payload.pays,
        langue=payload.langue,
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return _user_out(db, user)


@router.patch("/users/{user_id}", response_model=AdminUserOut)
def update_user(user_id: uuid.UUID, payload: AdminUserUpdate, admin: AdminUser, db: DbDep):
    user = _get_user_or_404(db, user_id)
    changes = payload.model_dump(exclude_unset=True)

    # Guard against an admin locking themselves out (also guarantees at least one admin remains)
    if user.id == admin.id and "role" in changes and changes["role"] != user.role:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot change your own role.")

    if "email" in changes:
        if changes["email"] is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Email cannot be empty.")
        existing = get_user_by_email(db, changes["email"])
        if existing and existing.id != user.id:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered.")

    password = changes.pop("password", None)
    if password:
        user.hashed_password = get_password_hash(password)

    if changes.get("role") is None:
        changes.pop("role", None)
    elif user.role == "teacher" and changes["role"] != "teacher":
        # A demoted teacher no longer supervises anyone
        db.execute(delete(TeacherStudent).where(TeacherStudent.teacher_id == user.id))

    for field, value in changes.items():
        setattr(user, field, value)

    db.commit()
    db.refresh(user)
    return _user_out(db, user)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: uuid.UUID, admin: AdminUser, db: DbDep):
    user = _get_user_or_404(db, user_id)
    if user.id == admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot delete your own account.")

    # Core DELETE rather than db.delete(user): the ORM would try to NULL workshops.admin_id
    # (NOT NULL) instead of letting the FK's ON DELETE rules run. In Postgres this:
    #   - keeps the user's sessions (user_id SET NULL → research data stays, anonymised)
    #   - removes workshops they own, memberships, teacher links and agent conversations
    db.expunge(user)
    db.execute(delete(User).where(User.id == user_id))
    db.commit()

