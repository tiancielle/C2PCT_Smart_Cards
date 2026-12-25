"""
WebSocket connections of live group sessions, held by this process.

The backend runs a single gunicorn worker (startup.sh), so every member of a
session is connected to this process and a broadcast is a plain loop over the
local sockets: no message broker (Redis) is needed. The session state itself is
persisted in the database (app/core/group_state.py), so a restart loses nothing:
clients reconnect and receive a fresh snapshot.
"""

import json
import logging
from typing import Dict, List

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class ConnectionManager:
    def __init__(self):
        # group_id (session or workshop id) -> open WebSocket connections
        self.active_connections: Dict[str, List[WebSocket]] = {}
        # websocket -> (user_id, workshop_id), used to kick removed students
        self._meta: Dict[WebSocket, tuple[str, str]] = {}

    async def connect(self, websocket: WebSocket, group_id: str, user_id: str, workshop_id: str):
        """Register an already-accepted websocket."""
        self.active_connections.setdefault(group_id, []).append(websocket)
        self._meta[websocket] = (user_id, workshop_id)

    def disconnect(self, websocket: WebSocket, group_id: str):
        self._meta.pop(websocket, None)
        connections = self.active_connections.get(group_id)
        if connections is not None:
            if websocket in connections:
                connections.remove(websocket)
            if not connections:
                del self.active_connections[group_id]

    async def broadcast(self, group_id: str, message: dict):
        """Send a message to every connection of the group."""
        text = json.dumps(message)
        dead = []
        for connection in list(self.active_connections.get(group_id, [])):
            try:
                await connection.send_text(text)
            except Exception as e:  # noqa: BLE001 — a closed socket must not stop the others
                logger.info(f"Dropping a closed websocket: {e}")
                dead.append(connection)
        for connection in dead:
            self.disconnect(connection, group_id)

    async def kick(self, user_id: str, workshop_ids: list[str]):
        """Close a user's live connections to these workshops."""
        await self._on_control(json.dumps({"action": "kick", "user_id": user_id, "workshop_ids": workshop_ids}))

    async def _on_control(self, message_str: str):
        msg = json.loads(message_str)
        if msg.get("action") != "kick":
            return
        for ws, (uid, wid) in list(self._meta.items()):
            if uid == msg["user_id"] and wid in msg["workshop_ids"]:
                try:
                    await ws.close(code=4003)
                except Exception:  # noqa: BLE001
                    pass


ws_manager = ConnectionManager()
