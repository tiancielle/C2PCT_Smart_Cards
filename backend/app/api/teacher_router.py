"""
Teacher API Router — scoped dashboard and student management.

All stat endpoints mirror admin_router.py but filter results to only the
teacher's assigned students. A global admin calling these endpoints sees
all data (same as their own admin dashboard).

Endpoints:
  GET  /api/teacher/stats/overview       → Scoped overview (admin: all, teacher: own students)
  GET  /api/teacher/students             → List students linked to the calling teacher
  POST /api/teacher/students             → Invite a student by email (pending until accepted)
  DELETE /api/teacher/students/{student_id} → Cancel invite / unlink a student
  GET  /api/teacher/my-teachers          → (student) pending invites + accepted teachers
  POST /api/teacher/my-teachers/{id}/accept|reject → (student) answer an invite
  DELETE /api/teacher/my-teachers/{id}   → (student) leave a teacher
  GET  /api/teacher/export/csv           → CSV export scoped to teacher's students
"""

import io
import logging
import uuid

import anyio

from fastapi import APIRouter, HTTPException, status, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import select, func, delete, or_
from sqlalchemy.orm import Session as DBSession
import pandas as pd

from app.api.deps import CurrentUser, TeacherOrAdminUser, DbDep
from app.db.models import (
    Session as DBSession_, User, TeacherStudent, CognitiveEvent,
    SessionParticipants, Workshop, WorkshopInvitation, WorkshopParticipant,
)
from app.core.ws_manager import ws_manager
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
        select(TeacherStudent.student_id).where(
            TeacherStudent.teacher_id == teacher.id,
            TeacherStudent.status == "accepted",
        )
    ).all()
    return list(rows)


def interaction_owner(session: DBSession_, interaction: dict) -> str | None:
    """Group sessions tag each interaction with its member; personal ones belong to the session owner."""
    return interaction.get("user_id") or (str(session.user_id) if session.user_id else None)


def _scoped_session_filter(db: DbDep, student_ids: list[uuid.UUID] | None):
    """Sessions owned by the students, plus group sessions they submitted answers in."""
    if student_ids is None:
        return True
    ids = {str(i) for i in student_ids}
    candidates = db.scalars(select(DBSession_).where(
        or_(DBSession_.user_id.in_(student_ids), DBSession_.workshop_id.is_not(None))
    )).all()
    scoped = [
        s.id for s in candidates
        if any(interaction_owner(s, i) in ids for i in (s.card_sequence or []))
        or (s.user_id and str(s.user_id) in ids)
    ]
    return DBSession_.id.in_(scoped)


def _scoped_sessions(db: DbDep, student_ids: list[uuid.UUID] | None):
    """Return a base query for sessions, optionally scoped to student_ids."""
    from app.db.models import Session as Sess
    stmt = select(Sess)
    if student_ids is not None:
        stmt = stmt.where(Sess.user_id.in_(student_ids))
    return db.scalars(stmt).all()


def _unlink(db: DbDep, link: TeacherStudent) -> None:
    """
    Delete a teacher–student link and remove the student from everything the
    teacher owns: workshop memberships, pending workshop invitations and
    group-session participation. Their sessions and answers are kept.
    """
    teacher_id, student_id = link.teacher_id, link.student_id
    student = db.get(User, student_id)
    owned_workshops = select(Workshop.id).where(Workshop.admin_id == teacher_id)
    db.execute(delete(WorkshopParticipant).where(
        WorkshopParticipant.user_id == student_id,
        WorkshopParticipant.workshop_id.in_(owned_workshops),
    ))
    db.execute(delete(SessionParticipants).where(
        SessionParticipants.user_id == student_id,
        SessionParticipants.session_id.in_(
            select(DBSession_.id).where(DBSession_.workshop_id.in_(owned_workshops))
        ),
    ))
    if student:
        db.execute(delete(WorkshopInvitation).where(
            WorkshopInvitation.email == student.email,
            WorkshopInvitation.status == "pending",
            WorkshopInvitation.workshop_id.in_(owned_workshops),
        ))
    workshop_ids = [str(w) for w in db.scalars(owned_workshops).all()]
    db.delete(link)
    db.commit()

    # Drop any live group-session connections to those workshops right away
    try:
        anyio.from_thread.run(ws_manager.kick, str(student_id), workshop_ids)
    except Exception as e:
        logging.getLogger(__name__).warning(f"Could not kick {student_id} from live sessions: {e}")


# ─── Student management ────────────────────────────────────────────────────────

class AddStudentRequest(BaseModel):
    email: EmailStr


class StudentOut(BaseModel):
    id: str
    email: str
    discipline: str | None
    niveau_etude: str | None
    linked_at: str
    status: str = "accepted"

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
                    status=link.status,
                )
            )
    return results


@router.post("/students", status_code=status.HTTP_201_CREATED, response_model=StudentOut)
def add_student(payload: AddStudentRequest, caller: TeacherOrAdminUser, db: DbDep):
    """
    Invite a student by email. The link stays 'pending' (and their data hidden)
    until the student accepts. Teachers only; admins get a 400.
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
            detail="Invitation already sent." if existing.status == "pending" else "Student already linked.",
        )

    link = TeacherStudent(teacher_id=caller.id, student_id=student.id, status="pending")
    db.add(link)
    db.commit()
    db.refresh(link)

    return StudentOut(
        id=str(student.id),
        email=student.email,
        discipline=student.discipline,
        niveau_etude=student.niveau_etude,
        linked_at=link.linked_at.isoformat(),
        status=link.status,
    )


@router.delete("/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_student(student_id: uuid.UUID, caller: TeacherOrAdminUser, db: DbDep):
    """
    Cancel a pending invite, or unlink a student (see _unlink).
    """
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
    _unlink(db, link)


# ─── Student side: teacher invitations ────────────────────────────────────────

class TeacherLinkOut(BaseModel):
    teacher_id: str
    teacher_email: str
    status: str
    linked_at: str


def _get_own_link(db: DbDep, student: User, teacher_id: uuid.UUID, status_: str) -> TeacherStudent:
    link = db.get(TeacherStudent, (teacher_id, student.id))
    if link is None or link.status != status_:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    return link


@router.get("/my-teachers", response_model=list[TeacherLinkOut])
def list_my_teachers(user: CurrentUser, db: DbDep):
    """The caller's teachers: pending invitations and accepted links."""
    links = db.scalars(select(TeacherStudent).where(TeacherStudent.student_id == user.id)).all()
    return [
        TeacherLinkOut(
            teacher_id=str(l.teacher_id),
            teacher_email=l.teacher.email,
            status=l.status,
            linked_at=l.linked_at.isoformat(),
        )
        for l in links
    ]


@router.post("/my-teachers/{teacher_id}/accept", status_code=status.HTTP_204_NO_CONTENT)
def accept_teacher(teacher_id: uuid.UUID, user: CurrentUser, db: DbDep):
    link = _get_own_link(db, user, teacher_id, "pending")
    link.status = "accepted"
    db.commit()


@router.post("/my-teachers/{teacher_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
def reject_teacher(teacher_id: uuid.UUID, user: CurrentUser, db: DbDep):
    db.delete(_get_own_link(db, user, teacher_id, "pending"))
    db.commit()


@router.delete("/my-teachers/{teacher_id}", status_code=status.HTTP_204_NO_CONTENT)
def leave_teacher(teacher_id: uuid.UUID, user: CurrentUser, db: DbDep):
    """Student leaves a teacher — same effect as the teacher removing them."""
    _unlink(db, _get_own_link(db, user, teacher_id, "accepted"))


# ─── Scoped Stats ──────────────────────────────────────────────────────────────

@router.get("/stats/overview", response_model=OverviewStatsResponse)
def get_scoped_overview_stats(caller: TeacherOrAdminUser, db: DbDep):
    """
    Returns dashboard stats. Admin → all data. Teacher → own students only.
    """
    student_ids = _get_student_ids(db, caller)

    from app.db.models import Session as Sess

    # Build session base filter
    sess_filter = _scoped_session_filter(db, student_ids)
    in_scope = (lambda s, i: True) if student_ids is None else (
        lambda s, i: interaction_owner(s, i) in {str(x) for x in student_ids}
    )

    total_sessions = db.scalar(
        select(func.count(Sess.id)).where(sess_filter)
    ) or 0

    if student_ids is not None:
        total_participants = len(student_ids)
    else:
        total_participants = db.scalar(select(func.count(User.id)).where(User.role == "participant")) or 0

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
            if not in_scope(s, inter):
                continue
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
    sess_filter = _scoped_session_filter(db, student_ids)
    ids = {str(x) for x in student_ids} if student_ids is not None else None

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
        for i, inter in enumerate(interactions):
            if inter.get("type") == "phase_evaluation":
                continue
            owner = interaction_owner(s, inter)
            if ids is not None and owner not in ids:
                continue
            user_info = user_map.get(owner, {}) if owner else {}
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
                "user_id": owner or "anonymous",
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
