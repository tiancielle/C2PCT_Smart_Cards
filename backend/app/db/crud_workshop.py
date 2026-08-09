"""
CRUD helpers for the Workshop model.
"""

import uuid
from sqlalchemy.orm import Session as DBSession
from app.db.models import Workshop
from app.schemas.workshop import WorkshopUpdate

def get_workshop(db: DBSession, workshop_id: uuid.UUID) -> Workshop | None:
    return db.get(Workshop, workshop_id)

def update_workshop(db: DBSession, workshop: Workshop, workshop_in: WorkshopUpdate) -> Workshop:
    if workshop_in.nom is not None:
        workshop.nom = workshop_in.nom
    db.commit()
    db.refresh(workshop)
    return workshop

def delete_workshop(db: DBSession, workshop: Workshop) -> None:
    db.delete(workshop)
    db.commit()
