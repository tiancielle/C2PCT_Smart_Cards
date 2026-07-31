import json
import logging
import uuid
from urllib.parse import unquote
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query, Depends
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.core.ws_manager import ws_manager
from app.core.security import verify_access_token
from app.db.database import get_db
from app.db.models import WorkshopParticipant

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ws", tags=["WebSockets"])

@router.websocket("/workshops/{workshop_id}")
async def workshop_websocket_endpoint(
    websocket: WebSocket,
    workshop_id: str,
    token: str = Query(...),
    db: Session = Depends(get_db)
):
    # 1. Authenticate JWT (URL-decode in case client encoded it)
    decoded_token = unquote(token)
    payload = verify_access_token(decoded_token)
    if not payload:
        await websocket.close(code=1008)
        return
        
    user_id = payload.get("sub")
    
    # 2. Verify Workshop Membership
    try:
        workshop_uuid = uuid.UUID(workshop_id)
        user_uuid = uuid.UUID(user_id)
    except ValueError:
        await websocket.close(code=1008)
        return
        
    participant = db.scalar(
        select(WorkshopParticipant).where(
            WorkshopParticipant.workshop_id == workshop_uuid,
            WorkshopParticipant.user_id == user_uuid
        )
    )
    if not participant:
        await websocket.close(code=1008)
        return

    # Connection accepted
    await ws_manager.connect(websocket, workshop_id)
    
    # Notify others that this user joined
    join_msg = {
        "type": "system",
        "action": "user_joined",
        "client_id": user_id,
        "group_id": workshop_id
    }
    await ws_manager.broadcast(workshop_id, join_msg)
    
    try:
        while True:
            data_str = await websocket.receive_text()
            try:
                data = json.loads(data_str)
                data["sender_id"] = user_id
                await ws_manager.broadcast(workshop_id, data)
            except json.JSONDecodeError:
                logger.warning(f"Invalid JSON received from {user_id}: {data_str}")
                
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, workshop_id)
        leave_msg = {
            "type": "system",
            "action": "user_left",
            "client_id": user_id,
            "group_id": workshop_id
        }
        await ws_manager.broadcast(workshop_id, leave_msg)
