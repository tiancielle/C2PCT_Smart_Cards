"""
Teacher API Router — scoped dashboard and student management.

Stats and exports cover only sessions run in the teacher's own workshops.
A global admin calling these endpoints sees all data.

Endpoints:
  GET  /api/teacher/stats/overview       → Scoped overview (admin: all, teacher: own workshops)
  GET  /api/teacher/students             → List students linked to the calling teacher
  POST /api/teacher/students             → Invite a student by email (pending until accepted)
  DELETE /api/teacher/students/{student_id} → Cancel invite / unlink a student
  GET  /api/teacher/students/{id}/history → A student's answers in the caller's workshops (admin: any user, all sessions)
  GET  /api/teacher/sessions             → Session library: group sessions in the caller's workshops (admin: all)
  GET  /api/teacher/sessions/{id}        → One session: synthesis, group answers, members
  GET  /api/teacher/my-teachers          → (student) pending invites + accepted teachers
  POST /api/teacher/my-teachers/{id}/accept|reject → (student) answer an invite
  DELETE /api/teacher/my-teachers/{id}   → (student) leave a teacher
  GET  /api/teacher/export/csv           → Research CSV of the teacher's workshops (admin: all)
"""

import logging
import uuid

import anyio

from fastapi import APIRouter, HTTPException, status, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import select, func, delete, or_

from app.api.deps import CurrentUser, TeacherOrAdminUser, DbDep
from app.db.models import (
    Session as DBSession_, User, TeacherStudent, CognitiveEvent,
    SessionParticipants, Workshop, WorkshopInvitation, WorkshopParticipant,
)
from app.api.export import build_export_dataframe
from app.core.ws_manager import ws_manager
from app.db.crud_auth import get_user_by_email
from app.schemas.admin import OverviewStatsResponse

router = APIRouter(prefix="/api/teacher", tags=["Teacher"])


# ─── Helpers ──────────────────────────────────────────────────────────────────

def median_session_minutes(db: DbDep, session_filter=True) -> float:
    """
    Median start→finish time of completed sessions. A median, not a mean: a session left
    open for days and finished later would otherwise dominate the figure.
    """
    durations = sorted(
        (s.completed_at - s.created_at).total_seconds() / 60
        for s in db.scalars(select(DBSession_).where(DBSession_.completed_at.is_not(None), session_filter)).all()
        if s.created_at
    )
    if not durations:
        return 0.0
    mid = len(durations) // 2
    return durations[mid] if len(durations) % 2 else (durations[mid - 1] + durations[mid]) / 2


def _scope(caller: User):
    """
    Which data a caller sees: admins everything, teachers only sessions run in their own workshops.
    Returns (session filter, user filter) for SQL queries.
    """
    if caller.role == "admin":
        return True, User.role == "participant"
    owned = select(Workshop.id).where(Workshop.admin_id == caller.id)
    members = select(WorkshopParticipant.user_id).where(
        WorkshopParticipant.workshop_id.in_(owned), WorkshopParticipant.user_id != caller.id
    )
    return DBSession_.workshop_id.in_(owned), User.id.in_(members)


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


# ─── Student history & session library ────────────────────────────────────────

def _owned_workshops(caller: User):
    return select(Workshop.id).where(Workshop.admin_id == caller.id)


def _answers(entries: list[dict]) -> list[dict]:
    keys = ("phase", "question_text", "user_answer", "user_questions", "rating", "time_spent_seconds", "timestamp")
    return [{k: e.get(k) for k in keys} for e in entries]


EVAL_KEYS = ("post_confidence", "post_satisfaction", "post_cognitive_load", "transition_reflection")


@router.get("/students/{student_id}/history")
def student_history(student_id: uuid.UUID, caller: TeacherOrAdminUser, db: DbDep):
    """
    A student's answers, grouped by session (newest first).
    Teacher: accepted students only, and only sessions run in the teacher's own workshops.
    Admin: any user, every session including personal ones.
    """
    student = db.get(User, student_id)
    if student is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if caller.role == "admin":
        query = select(DBSession_).where(or_(DBSession_.user_id == student_id, DBSession_.workshop_id.is_not(None)))
    else:
        link = db.get(TeacherStudent, (caller.id, student_id))
        if link is None or link.status != "accepted":
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found in your roster.")
        query = select(DBSession_).where(DBSession_.workshop_id.in_(_owned_workshops(caller)))

    workshops = {w.id: w.nom for w in db.scalars(select(Workshop)).all()}
    sid = str(student_id)
    sessions = []
    for s in db.scalars(query.order_by(DBSession_.created_at.desc())).all():
        seq = s.card_sequence or []
        if s.workshop_id:
            answers = [e for e in seq if e.get("user_id") == sid and not e.get("type")]
            ev = next((e for e in seq if e.get("type") == "member_evaluation" and e.get("user_id") == sid), {})
            evaluation = {k: ev.get(k) for k in EVAL_KEYS} if ev else None
        elif s.user_id == student_id:
            answers = [e for e in seq if not e.get("type")]
            evaluation = {k: getattr(s, k) for k in EVAL_KEYS} if s.completed_at else None
        else:
            continue
        if not answers and not evaluation:
            continue
        sessions.append({
            "session_id": str(s.id),
            "mode": s.mode,
            "workshop_id": str(s.workshop_id) if s.workshop_id else None,
            "workshop_name": workshops.get(s.workshop_id),
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "status": "completed" if s.completed_at else s.status,
            "answers": _answers(answers),
            "evaluation": evaluation,
        })
    return {
        "student": {"id": sid, "email": student.email, "discipline": student.discipline, "niveau_etude": student.niveau_etude},
        "sessions": sessions,
    }


def _library_session(db: DbDep, caller: User, session_id: uuid.UUID) -> DBSession_:
    session = db.get(DBSession_, session_id)
    if session is None or session.workshop_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    if caller.role != "admin" and db.get(Workshop, session.workshop_id).admin_id != caller.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    return session


@router.get("/sessions")
def session_library(caller: TeacherOrAdminUser, db: DbDep):
    """Group sessions with their saved synthesis: the caller's own workshops (admin: all), newest first."""
    query = select(DBSession_).where(DBSession_.workshop_id.is_not(None))
    if caller.role != "admin":
        query = query.where(DBSession_.workshop_id.in_(_owned_workshops(caller)))
    workshops = {w.id: w for w in db.scalars(select(Workshop)).all()}
    out = []
    for s in db.scalars(query.order_by(DBSession_.created_at.desc())).all():
        seq = s.card_sequence or []
        w = workshops.get(s.workshop_id)
        out.append({
            "session_id": str(s.id),
            "workshop_id": str(s.workshop_id),
            "workshop_name": w.nom if w else None,
            "is_host": bool(w and w.admin_id == caller.id),
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "status": "completed" if s.completed_at else s.status,
            "members": len({e.get("user_id") for e in seq if e.get("user_id") and not e.get("type")}),
            "group_answers": sum(1 for e in seq if e.get("type") == "group_card"),
            "summary": next((e.get("text") for e in seq if e.get("type") == "group_summary"), None),
        })
    return out


@router.get("/sessions/{session_id}")
def session_detail(session_id: uuid.UUID, caller: TeacherOrAdminUser, db: DbDep):
    s = _library_session(db, caller, session_id)
    seq = s.card_sequence or []
    workshop = db.get(Workshop, s.workshop_id)
    member_ids = list(dict.fromkeys(e["user_id"] for e in seq if e.get("user_id") and not e.get("type")))
    members = []
    for uid in member_ids:
        user = db.get(User, uuid.UUID(uid))
        ev = next((e for e in seq if e.get("type") == "member_evaluation" and e.get("user_id") == uid), None)
        members.append({
            "user_id": uid,
            "email": user.email if user else None,
            "answers": _answers([e for e in seq if e.get("user_id") == uid and not e.get("type")]),
            "evaluation": {k: ev.get(k) for k in EVAL_KEYS} if ev else None,
        })
    return {
        "session_id": str(s.id),
        "workshop_id": str(s.workshop_id),
        "workshop_name": workshop.nom if workshop else None,
        "is_host": bool(workshop and workshop.admin_id == caller.id),
        "created_at": s.created_at.isoformat() if s.created_at else None,
        "status": "completed" if s.completed_at else s.status,
        "summary": next((e.get("text") for e in seq if e.get("type") == "group_summary"), None),
        "group_answers": [
            {k: e.get(k) for k in ("phase", "question_text", "answer", "justification", "outcome")}
            for e in seq if e.get("type") == "group_card"
        ],
        "members": members,
    }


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
            teacher_id=str(link.teacher_id),
            teacher_email=link.teacher.email,
            status=link.status,
            linked_at=link.linked_at.isoformat(),
        )
        for link in links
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
    Returns dashboard stats. Admin → all data. Teacher → sessions in their own workshops only.
    """
    from app.db.models import Session as Sess

    sess_filter, user_filter = _scope(caller)

    total_sessions = db.scalar(
        select(func.count(Sess.id)).where(sess_filter)
    ) or 0

    total_participants = db.scalar(select(func.count(User.id)).where(user_filter)) or 0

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

    # Typical duration (median of completed sessions)
    avg_minutes = median_session_minutes(db, sess_filter)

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
            if inter.get("type"):  # phase/member evaluations, group cards, synthesis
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
    # No sessions in scope → no insights (never fall back to everyone's)
    cog_filter = CognitiveEvent.session_id.in_(scoped_session_ids) if caller.role != "admin" else True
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


# ─── Research CSV Export ───────────────────────────────────────────────────────

@router.get("/export/csv")
def export_scoped_csv(caller: TeacherOrAdminUser, db: DbDep):
    """Research export: the caller's own workshops (admin: everything)."""
    sess_filter, _ = _scope(caller)
    df = build_export_dataframe(db, sess_filter)
    csv_data = df.to_csv(index=False)
    filename = f"c2pct_teacher_{caller.id}_export.csv" if caller.role == "teacher" else "c2pct_sessions_export.csv"
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )
