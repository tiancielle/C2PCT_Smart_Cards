import json
import logging
from typing import Dict, List

from fastapi import WebSocket
from app.core.redis import redis_manager

logger = logging.getLogger(__name__)

CONTROL_CHANNEL = "ws_control"


class ConnectionManager:
    def __init__(self):
        # Maps group_id -> list of active WebSocket connections in this local worker
        self.active_connections: Dict[str, List[WebSocket]] = {}
        # websocket -> (user_id, workshop_id), used to kick removed students
        self._meta: Dict[WebSocket, tuple[str, str]] = {}
        # Keeps track of whether we've already subscribed to the redis channel for a group
        self._subscribed_groups = set()
        self._control_subscribed = False

    async def connect(self, websocket: WebSocket, group_id: str, user_id: str, workshop_id: str):
        """Register an already-accepted websocket."""
        if group_id not in self.active_connections:
            self.active_connections[group_id] = []
        self.active_connections[group_id].append(websocket)
        self._meta[websocket] = (user_id, workshop_id)

        # If this is the first connection on this worker for this group, subscribe to Redis
        if group_id not in self._subscribed_groups:
            await redis_manager.subscribe(
                channel=f"group_{group_id}",
                callback=self._pubsub_callback(group_id)
            )
            self._subscribed_groups.add(group_id)
        if not self._control_subscribed:
            await redis_manager.subscribe(channel=CONTROL_CHANNEL, callback=self._on_control)
            self._control_subscribed = True

    def disconnect(self, websocket: WebSocket, group_id: str):
        self._meta.pop(websocket, None)
        if group_id in self.active_connections:
            if websocket in self.active_connections[group_id]:
                self.active_connections[group_id].remove(websocket)
            if len(self.active_connections[group_id]) == 0:
                del self.active_connections[group_id]
                # Note: We keep the redis subscription alive for simplicity,
                # or we could unsubscribe if we added that to RedisPubSubManager.

    async def broadcast(self, group_id: str, message: dict):
        """
        Sends a message to all users in the group, across ALL workers, via Redis.
        """
        await redis_manager.publish(f"group_{group_id}", message)

    async def kick(self, user_id: str, workshop_ids: list[str]):
        """Close a user's live connections to these workshops, on every worker."""
        await redis_manager.publish(CONTROL_CHANNEL, {"action": "kick", "user_id": user_id, "workshop_ids": workshop_ids})

    async def _on_control(self, message_str: str):
        msg = json.loads(message_str)
        if msg.get("action") != "kick":
            return
        for ws, (uid, wid) in list(self._meta.items()):
            if uid == msg["user_id"] and wid in msg["workshop_ids"]:
                try:
                    await ws.close(code=4003)
                except Exception:
                    pass

    def _pubsub_callback(self, group_id: str):
        """
        Returns an async callback that gets called whenever a message is published
        to this group's Redis channel. It forwards the message to all LOCAL websockets.
        """
        async def callback(message_str: str):
            connections = self.active_connections.get(group_id, [])
            dead_connections = []
            for connection in connections:
                try:
                    await connection.send_text(message_str)
                except Exception as e:
                    logger.error(f"Error sending message to websocket: {e}")
                    dead_connections.append(connection)

            # Cleanup any dead connections
            for dead in dead_connections:
                self.disconnect(dead, group_id)

        return callback

ws_manager = ConnectionManager()
