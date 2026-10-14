import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import select
from typing import List

from app.db.database import get_db
from app.db.models import User, Workshop, WorkshopParticipant, WorkshopInvitation, Session as GameSession, SessionMode
from app.db import crud_workshop
from app.api.deps import get_current_user
from app.schemas.workshop import WorkshopCreate, WorkshopUpdate, WorkshopResponse, WorkshopInviteCreate, WorkshopParticipantResponse

router = APIRouter(prefix="/workshops", tags=["Workshops"])


@router.post("", response_model=WorkshopResponse)
def create_workshop(
    workshop_in: WorkshopCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new persistent workshop and automatically add the creator as a participant."""
    new_workshop = Workshop(
        nom=workshop_in.nom,
        admin_id=current_user.id
    )
    db.add(new_workshop)
    db.commit()
    db.refresh(new_workshop)

    # Add the creator as a participant
    participant = WorkshopParticipant(
        workshop_id=new_workshop.id,
        user_id=current_user.id
    )
    db.add(participant)
    db.commit()

    # Re-fetch with relationships
    return get_workshop_with_relationships(db, new_workshop.id)


@router.get("", response_model=List[WorkshopResponse])
def list_user_workshops(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all workshops the current user is a participant of."""
    stmt = (
        select(Workshop)
        .join(WorkshopParticipant)
        .where(WorkshopParticipant.user_id == current_user.id)
        .order_by(Workshop.created_at.desc())
    )
    workshops = db.scalars(stmt).all()
    
    # Manually map response to include nested user data for participants
    responses = []
    for w in workshops:
        responses.append(get_workshop_with_relationships(db, w.id))
    return responses


@router.get("/{workshop_id}", response_model=WorkshopResponse)
def get_workshop(
    workshop_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get a specific workshop if the user is a participant."""
    check_membership(db, workshop_id, current_user.id)
    return get_workshop_with_relationships(db, workshop_id)


@router.put("/{workshop_id}", response_model=WorkshopResponse)
def update_workshop(
    workshop_id: uuid.UUID,
    workshop_in: WorkshopUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update a workshop's details. Only the admin can update."""
    workshop = crud_workshop.get_workshop(db, workshop_id)
    if not workshop:
        raise HTTPException(status_code=404, detail="Workshop not found")
    if workshop.admin_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the workshop admin can update it")
    
    crud_workshop.update_workshop(db, workshop, workshop_in)
    return get_workshop_with_relationships(db, workshop_id)


@router.delete("/{workshop_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workshop(
    workshop_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a workshop. Only the admin can delete."""
    workshop = crud_workshop.get_workshop(db, workshop_id)
    if not workshop:
        raise HTTPException(status_code=404, detail="Workshop not found")
    if workshop.admin_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the workshop admin can delete it")
    
    crud_workshop.delete_workshop(db, workshop)
    return None


@router.post("/{workshop_id}/invite", response_model=WorkshopResponse)
def invite_user(
    workshop_id: uuid.UUID,
    invite_in: WorkshopInviteCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Invite a user to the workshop by email. Only the workshop admin can invite."""
    workshop = db.get(Workshop, workshop_id)
    if not workshop:
        raise HTTPException(status_code=404, detail="Workshop not found")
    if workshop.admin_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the workshop admin can invite members")

    # Check if user is already a participant
    target_user = db.scalar(select(User).where(User.email == invite_in.email))
    if target_user:
        existing_participant = db.scalar(
            select(WorkshopParticipant).where(
                WorkshopParticipant.workshop_id == workshop_id,
                WorkshopParticipant.user_id == target_user.id
            )
        )
        if existing_participant:
            raise HTTPException(status_code=400, detail="User is already a participant")

    # Check if invitation already exists and is pending
    existing_invite = db.scalar(
        select(WorkshopInvitation).where(
            WorkshopInvitation.workshop_id == workshop_id,
            WorkshopInvitation.email == invite_in.email,
            WorkshopInvitation.status == "pending"
        )
    )
    if existing_invite:
        raise HTTPException(status_code=400, detail="Invitation already sent")

    new_invite = WorkshopInvitation(
        workshop_id=workshop_id,
        email=invite_in.email,
        status="pending"
    )
    db.add(new_invite)
    db.commit()

    return get_workshop_with_relationships(db, workshop_id)


@router.get("/invitations/pending")
def list_pending_invitations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List pending invitations for the current user's email."""
    stmt = select(WorkshopInvitation).where(
        WorkshopInvitation.email == current_user.email,
        WorkshopInvitation.status == "pending"
    ).order_by(WorkshopInvitation.created_at.desc())
    
    invites = db.scalars(stmt).all()
    results = []
    for inv in invites:
        workshop = db.get(Workshop, inv.workshop_id)
        if workshop:
            results.append({
                "id": inv.id,
                "workshop_name": workshop.nom,
                "admin_email": workshop.admin.email,
                "created_at": inv.created_at
            })
    return results


@router.post("/invitations/{invite_id}/accept")
def accept_invitation(
    invite_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Accept a pending invitation."""
    invite = db.get(WorkshopInvitation, invite_id)
    if not invite or invite.status != "pending":
        raise HTTPException(status_code=404, detail="Invitation not found or not pending")
    
    if invite.email != current_user.email:
        raise HTTPException(status_code=403, detail="Not your invitation")

    # Mark as accepted
    invite.status = "accepted"

    # Add as participant only if not already a member
    from sqlalchemy import select as sa_select
    existing = db.scalar(
        sa_select(WorkshopParticipant).where(
            WorkshopParticipant.workshop_id == invite.workshop_id,
            WorkshopParticipant.user_id == current_user.id,
        )
    )
    if not existing:
        participant = WorkshopParticipant(
            workshop_id=invite.workshop_id,
            user_id=current_user.id
        )
        db.add(participant)

    db.commit()

    return {"status": "accepted", "workshop_id": invite.workshop_id}


@router.post("/invitations/{invite_id}/reject")
def reject_invitation(
    invite_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Reject a pending invitation."""
    invite = db.get(WorkshopInvitation, invite_id)
    if not invite or invite.status != "pending":
        raise HTTPException(status_code=404, detail="Invitation not found")
    
    if invite.email != current_user.email:
        raise HTTPException(status_code=403, detail="Not your invitation")

    invite.status = "rejected"
    db.commit()

    return {"status": "rejected"}


@router.post("/{workshop_id}/sessions")
def start_workshop_session(
    workshop_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Start a new GameSession for this workshop.
    Only the workshop owner (e.g. the teacher) can start a session; members join it.
    """
    workshop = db.get(Workshop, workshop_id)
    if not workshop:
        raise HTTPException(status_code=404, detail="Workshop not found")
    if workshop.admin_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the workshop owner can start sessions")

    new_session = GameSession(
        user_id=current_user.id,
        workshop_id=workshop_id,
        mode=SessionMode.GROUP.value
    )
    db.add(new_session)
    db.commit()
    db.refresh(new_session)
    return {"session_id": new_session.id}


@router.get("/{workshop_id}/sessions/active")
def get_active_workshop_sessions(
    workshop_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List active sessions for this workshop."""
    check_membership(db, workshop_id, current_user.id)

    stmt = select(GameSession).where(
        GameSession.workshop_id == workshop_id,
        GameSession.status == "active"
    ).order_by(GameSession.created_at.desc())
    
    active_sessions = db.scalars(stmt).all()
    return active_sessions


# ─── Helper Functions ─────────────────────────────────────────────────────────

def check_membership(db: Session, workshop_id: uuid.UUID, user_id: uuid.UUID):
    participant = db.scalar(
        select(WorkshopParticipant).where(
            WorkshopParticipant.workshop_id == workshop_id,
            WorkshopParticipant.user_id == user_id
        )
    )
    if not participant:
        raise HTTPException(status_code=403, detail="You are not a member of this workshop")


def get_workshop_with_relationships(db: Session, workshop_id: uuid.UUID) -> dict:
    w = db.get(Workshop, workshop_id)
    if not w:
        raise HTTPException(status_code=404, detail="Workshop not found")
    
    parts = []
    for p in w.participants:
        role = "admin" if p.user_id == w.admin_id else "participant"
        parts.append(WorkshopParticipantResponse(
            user_id=p.user_id,
            email=p.user.email,
            role=role,
            joined_at=p.joined_at
        ))
    
    return WorkshopResponse(
        id=w.id,
        nom=w.nom,
        admin_id=w.admin_id,
        created_at=w.created_at,
        participants=parts,
        invitations=list(w.invitations)
    )
