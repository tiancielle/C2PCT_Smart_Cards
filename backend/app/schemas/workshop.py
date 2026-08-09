from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr
from uuid import UUID

class WorkshopBase(BaseModel):
    nom: str

class WorkshopCreate(WorkshopBase):
    pass

class WorkshopUpdate(BaseModel):
    nom: str | None = None

class WorkshopParticipantResponse(BaseModel):
    user_id: UUID
    email: str
    role: str
    joined_at: datetime
    
    model_config = ConfigDict(from_attributes=True)

class WorkshopInvitationResponse(BaseModel):
    id: UUID
    workshop_id: UUID
    email: EmailStr
    status: str
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)

class WorkshopResponse(WorkshopBase):
    id: UUID
    admin_id: UUID
    created_at: datetime
    participants: list[WorkshopParticipantResponse] = []
    invitations: list[WorkshopInvitationResponse] = []

    model_config = ConfigDict(from_attributes=True)

class WorkshopInviteCreate(BaseModel):
    email: EmailStr
