from pydantic import BaseModel, Field

from app.schemas.session import CardInteraction


class FacilitatorRequest(BaseModel):
    current_phase: str

class FacilitatorResponse(BaseModel):
    message: str


class CoachRequest(BaseModel):
    current_phase: str
    strategy_name: str
    user_answer: str | None = None

class CoachResponse(BaseModel):
    message: str


class CreativityRequest(BaseModel):
    current_phase: str
    card_text: str

class CreativityResponse(BaseModel):
    message: str
