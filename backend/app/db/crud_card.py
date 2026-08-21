"""
CRUD helpers for the Card model. 
"""

import uuid
from sqlalchemy.orm import Session as DBSession
from app.db.models import Card
from app.schemas.session import CardCreate, CardUpdate

def get_card(db: DBSession, card_id: uuid.UUID) -> Card | None:
    return db.get(Card, card_id)

def get_cards(db: DBSession) -> list[Card]:
    return db.query(Card).order_by(Card.phase, Card.order_in_phase).all()

def create_card(db: DBSession, card_in: CardCreate) -> Card:
    new_card = Card(
        phase=card_in.phase,
        question_text=card_in.question_text,
        order_in_phase=card_in.order_in_phase,
        fos_type=card_in.fos_type,
        translations=card_in.translations
    )
    db.add(new_card)
    db.commit()
    db.refresh(new_card)
    return new_card

def update_card(db: DBSession, card: Card, card_in: CardUpdate) -> Card:
    if card_in.phase is not None:
        card.phase = card_in.phase
    if card_in.question_text is not None:
        card.question_text = card_in.question_text
    if card_in.order_in_phase is not None:
        card.order_in_phase = card_in.order_in_phase
    if card_in.fos_type is not None:
        card.fos_type = card_in.fos_type
    if card_in.translations is not None:
        card.translations = card_in.translations
    db.commit()
    db.refresh(card)
    return card

def delete_card(db: DBSession, card: Card) -> None:
    db.delete(card)
    db.commit()