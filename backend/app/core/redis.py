import asyncio
import json
import logging
from typing import Callable, Awaitable

from redis.asyncio import Redis, ConnectionError
from app.core.config import settings

logger = logging.getLogger(__name__)

class RedisPubSubManager:
    """
    Manages Redis Pub/Sub for WebSockets.
    Includes a graceful fallback to an in-memory broker if Redis is unavailable.
    """
    def __init__(self, redis_url: str):
        self.redis_url = redis_url
        self.redis: Redis | None = None
        self.pubsub = None
        self._is_connected = False
        
        # In-memory fallback (local to this process)
        self._local_subscribers: dict[str, list[Callable[[str], Awaitable[None]]]] = {}

    async def connect(self):
        try:
            self.redis = Redis.from_url(self.redis_url, decode_responses=True)
            # Ping to verify connection
            await self.redis.ping()
            self.pubsub = self.redis.pubsub()
            self._is_connected = True
            logger.info("Connected to Redis successfully.")
        except ConnectionError as e:
            logger.warning(f"Could not connect to Redis: {e}. Falling back to in-memory PubSub.")
            self._is_connected = False
            self.redis = None
            self.pubsub = None

    async def disconnect(self):
        if self.redis:
            await self.redis.close()
            self._is_connected = False

    async def publish(self, channel: str, message: dict):
        msg_str = json.dumps(message)
        if self._is_connected and self.redis:
            try:
                await self.redis.publish(channel, msg_str)
                return
            except ConnectionError:
                logger.warning("Lost Redis connection during publish. Falling back to local.")
                
        # In-memory fallback
        if channel in self._local_subscribers:
            for callback in self._local_subscribers[channel]:
                asyncio.create_task(callback(msg_str))

    async def subscribe(self, channel: str, callback: Callable[[str], Awaitable[None]]):
        if self._is_connected and self.pubsub:
            try:
                await self.pubsub.subscribe(channel)
                asyncio.create_task(self._listen_to_channel(channel, callback))
                return
            except ConnectionError:
                logger.warning("Lost Redis connection during subscribe. Falling back to local.")
        
        # In-memory fallback
        if channel not in self._local_subscribers:
            self._local_subscribers[channel] = []
        self._local_subscribers[channel].append(callback)

    async def unsubscribe(self, channel: str, callback: Callable[[str], Awaitable[None]]):
        # In-memory removal
        if channel in self._local_subscribers and callback in self._local_subscribers[channel]:
            self._local_subscribers[channel].remove(callback)
            
        # Redis removal
        if self._is_connected and self.pubsub:
            # Note: actual unsubscribe logic is trickier with async iterators. 
            # We rely on closing the connection manager loop for full cleanup.
            pass

    async def _listen_to_channel(self, channel: str, callback: Callable[[str], Awaitable[None]]):
        if not self.pubsub:
            return
        try:
            async for message in self.pubsub.listen():
                if message["type"] == "message" and message["channel"] == channel:
                    await callback(message["data"])
        except ConnectionError:
            pass

redis_manager = RedisPubSubManager(settings.REDIS_URL)
