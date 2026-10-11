"""
Teacher API Router — scoped dashboard and student management.

All stat endpoints mirror admin_router.py but filter results to only the
teacher's assigned students. A global admin calling these endpoints sees
all data (same as their own admin dashboard).

Endpoints:
  GET  /api/teacher/stats/overview       → Scoped overview (admin: all, teacher: own students)
  GET  /api/teacher/students             → List students linked to the calling teacher
  POST /api/teacher/students             → Link a student by email
  DELETE /api/teacher/students/{student_id} → Unlink a student
  GET  /api/teacher/export/csv           → CSV export scoped to teacher's students
"""

import io
import uuid

from fastapi import APIRouter, HTTPException, status, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import select, func
from sqlalchemy.orm import Session as DBSession
import pandas as pd

from app.api.deps import TeacherOrAdminUser, DbDep
from app.db.models import Session as DBSession_, User, TeacherStudent, CognitiveEvent
from app.db.crud_auth import get_user_by_email
from app.schemas.admin import OverviewStatsResponse

router = APIRouter(prefix="/api/teacher", tags=["Teacher"])


# ─── Helpers ──────────────────────────────────────────────────────────────────

def _get_student_ids(db: DbDep, teacher: User) -> list[uuid.UUID] | None:
    """
    Return the set of student UUIDs this teacher supervises.
    Returns None if the caller is an admin (no scope restriction).
    """
    if teacher.role == "admin":
        return None  # admin sees everything

    rows = db.scalars(
        select(TeacherStudent.student_id).where(TeacherStudent.teacher_id == teacher.id)
    ).all()
    return list(rows)


def _scoped_sessions(db: DbDep, student_ids: list[uuid.UUID] | None):
    """Return a base query for sessions, optionally scoped to student_ids."""
    from app.db.models import Session as Sess
    stmt = select(Sess)
    if student_ids is not None:
        stmt = stmt.where(Sess.user_id.in_(student_ids))
    return db.scalars(stmt).all()


# ─── Student management ────────────────────────────────────────────────────────

class AddStudentRequest(BaseModel):
    email: EmailStr


class StudentOut(BaseModel):
    id: str
    email: str
    discipline: str | None
    niveau_etude: str | None
    linked_at: str

    model_config = {"from_attributes": True}


@router.get("/students", response_model=list[StudentOut])
def list_students(caller: TeacherOrAdminUser, db: DbDep):
    """List all students linked to the calling teacher. Admins see all users."""
    if caller.role == "admin":
        users = db.scalars(select(User).where(User.role == "participant")).all()
        return [
            StudentOut(
                id=str(u.id),
                email=u.email,
                discipline=u.discipline,
                niveau_etude=u.niveau_etude,
                linked_at=str(u.created_at),
            )
            for u in users
        ]

    links = db.scalars(
        select(TeacherStudent).where(TeacherStudent.teacher_id == caller.id)
    ).all()

    results = []
    for link in links:
        student = db.get(User, link.student_id)
        if student:
            results.append(
                StudentOut(
                    id=str(student.id),
                    email=student.email,
                    discipline=student.discipline,
                    niveau_etude=student.niveau_etude,
                    linked_at=link.linked_at.isoformat(),
                )
            )
    return results


@router.post("/students", status_code=status.HTTP_201_CREATED, response_model=StudentOut)
def add_student(payload: AddStudentRequest, caller: TeacherOrAdminUser, db: DbDep):
    """
    Link a student to the calling teacher by email.
    The student must already have an account. Teachers only; admins get a 400.
    """
    if caller.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Admins don't manage teacher–student links. Use teacher role.",
        )

    student = get_user_by_email(db, payload.email)
    if student is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No user found with email {payload.email}. They must register first.",
        )
    if student.role not in ("participant",):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You can only link participant accounts as students.",
        )

    # Check for duplicate
    existing = db.get(TeacherStudent, (caller.id, student.id))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Student already linked.",
        )

    link = TeacherStudent(teacher_id=caller.id, student_id=student.id)
    db.add(link)
    db.commit()
    db.refresh(link)

    return StudentOut(
        id=str(student.id),
        email=student.email,
        discipline=student.discipline,
        niveau_etude=student.niveau_etude,
        linked_at=link.linked_at.isoformat(),
    )


@router.delete("/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_student(student_id: uuid.UUID, caller: TeacherOrAdminUser, db: DbDep):
    """Unlink a student from the calling teacher."""
    if caller.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Admins don't manage teacher–student links.",
        )

    link = db.get(TeacherStudent, (caller.id, student_id))
    if link is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Student not found in your roster.",
        )
    db.delete(link)
    db.commit()


# ─── Scoped Stats ──────────────────────────────────────────────────────────────

@router.get("/stats/overview", response_model=OverviewStatsResponse)
def get_scoped_overview_stats(caller: TeacherOrAdminUser, db: DbDep):
    """
    Returns dashboard stats. Admin → all data. Teacher → own students only.
    """
    student_ids = _get_student_ids(db, caller)

    from app.db.models import Session as Sess

    # Build session base filter
    sess_filter = Sess.user_id.in_(student_ids) if student_ids is not None else True

    total_sessions = db.scalar(
        select(func.count(Sess.id)).where(sess_filter)
    ) or 0

    if student_ids is not None:
        total_participants = len(student_ids)
    else:
        total_participants = db.scalar(select(func.count(User.id))) or 0

    # Mode distribution
    sessions_by_mode: dict = {}
    mode_rows = db.execute(
        select(Sess.mode, func.count(Sess.id))
        .where(sess_filter)
        .group_by(Sess.mode)
    ).all()
    for mode, count in mode_rows:
        sessions_by_mode[mode] = count

    # Discipline distribution (from linked students or all users)
    user_filter = User.id.in_(student_ids) if student_ids is not None else True
    participants_by_discipline: dict = {}
    disc_rows = db.execute(
        select(User.discipline, func.count(User.id))
        .where(User.discipline.is_not(None), user_filter)
        .group_by(User.discipline)
    ).all()
    for disc, count in disc_rows:
        if disc:
            participants_by_discipline[disc] = count

    # Country distribution
    participants_by_country: dict = {}
    country_rows = db.execute(
        select(User.pays, func.count(User.id))
        .where(User.pays.is_not(None), user_filter)
        .group_by(User.pays)
    ).all()
    for country, count in country_rows:
        if country:
            participants_by_country[country] = count

    # Avg duration
    avg_dur = db.execute(
        select(func.avg(
            func.extract('epoch', Sess.completed_at) - func.extract('epoch', Sess.created_at)
        ))
        .where(Sess.completed_at.is_not(None), sess_filter)
    ).scalar() or 0.0
    avg_minutes = float(avg_dur) / 60.0

    # Confidence delta
    conf_data = db.execute(
        select(Sess.pre_confidence, Sess.post_confidence)
        .where(Sess.pre_confidence.is_not(None), Sess.post_confidence.is_not(None), sess_filter)
    ).all()
    total_delta = sum(post - pre for pre, post in conf_data)
    confidence_delta = total_delta / len(conf_data) if conf_data else 0.0

    # Phase stats
    phase_stats: dict = {}
    completed = db.scalars(
        select(Sess).where(Sess.completed_at.is_not(None), sess_filter)
    ).all()
    for s in completed:
        if not s.card_sequence:
            continue
        for inter in s.card_sequence:
            phase = inter.get("phase")
            if not phase:
                continue
            if phase not in phase_stats:
                phase_stats[phase] = {"total_time": 0, "total_rating": 0, "count": 0, "rated_count": 0}
            phase_stats[phase]["count"] += 1
            phase_stats[phase]["total_time"] += inter.get("time_spent_seconds") or 0
            rating = inter.get("rating")
            if rating in ("like", "dislike"):
                phase_stats[phase]["total_rating"] += (1 if rating == "like" else 0)
                phase_stats[phase]["rated_count"] += 1

    formatted_phase_stats = {
        phase: {
            "avg_time_seconds": d["total_time"] / d["count"] if d["count"] else 0,
            "avg_rating": d["total_rating"] / d["rated_count"] if d["rated_count"] else 0,
            "count": d["count"],
        }
        for phase, d in phase_stats.items()
    }

    # Cognitive insights (scoped by session)
    scoped_session_ids = [s.id for s in completed]
    cog_filter = CognitiveEvent.session_id.in_(scoped_session_ids) if scoped_session_ids else True
    cognitive_events = db.execute(
        select(CognitiveEvent)
        .where(cog_filter)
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
            "session_id": str(ev.session_id),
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
        cognitive_insights=insights,
    )


# ─── Scoped CSV Export ─────────────────────────────────────────────────────────

@router.get("/export/csv")
def export_scoped_csv(caller: TeacherOrAdminUser, db: DbDep):
    """Export session data scoped to teacher's students (admin: all)."""
    from app.db.models import Session as Sess, Card

    student_ids = _get_student_ids(db, caller)
    sess_filter = Sess.user_id.in_(student_ids) if student_ids is not None else True

    all_cards = db.scalars(select(Card)).all()
    card_map = {str(c.id): {"question_text": c.question_text, "phase": c.phase} for c in all_cards}

    all_users = db.scalars(select(User)).all()
    user_map = {
        str(u.id): {"email": u.email, "discipline": u.discipline, "niveau_etude": u.niveau_etude, "pays": u.pays}
        for u in all_users
    }

    sessions = db.scalars(select(Sess).where(Sess.completed_at.is_not(None), sess_filter)).all()

    rows = []
    for s in sessions:
        interactions = s.card_sequence or []
        user_info = user_map.get(str(s.user_id), {}) if s.user_id else {}
        for i, inter in enumerate(interactions):
            if inter.get("type") == "phase_evaluation":
                continue
            card_id = str(inter.get("card_id", "")) if inter.get("card_id") else ""
            question_text = inter.get("question_text", "") or ""
            card_phase = inter.get("phase", "")
            if not question_text and card_id:
                db_card = card_map.get(card_id, {})
                question_text = db_card.get("question_text", "")
                if not card_phase:
                    card_phase = db_card.get("phase", "")
            rows.append({
                "session_id": str(s.id),
                "mode": s.mode,
                "created_at": s.created_at.replace(tzinfo=None) if s.created_at else None,
                "completed_at": s.completed_at.replace(tzinfo=None) if s.completed_at else None,
                "pre_confidence": s.pre_confidence,
                "post_confidence": s.post_confidence,
                "user_id": str(s.user_id) if s.user_id else "anonymous",
                "user_email": user_info.get("email", ""),
                "user_discipline": user_info.get("discipline", ""),
                "user_niveau_etude": user_info.get("niveau_etude", ""),
                "user_pays": user_info.get("pays", ""),
                "interaction_index": i,
                "card_id": card_id,
                "card_phase": card_phase,
                "card_question_text": question_text,
                "rating": inter.get("rating"),
                "action_taken": inter.get("action_taken"),
                "time_spent_seconds": inter.get("time_spent_seconds"),
                "user_answer": inter.get("user_answer"),
            })

    df = pd.DataFrame(rows)
    csv_data = df.to_csv(index=False)
    filename = f"c2pct_teacher_{caller.id}_export.csv" if caller.role == "teacher" else "c2pct_sessions_export.csv"
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )
