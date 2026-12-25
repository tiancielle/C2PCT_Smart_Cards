"""
Attempt limits for the /auth endpoints (brute force, mass registration).

In memory on purpose: the API runs in one process (startup.sh, one gunicorn
worker), so one counter per process is the whole picture. Counters are lost on
restart, which only resets the limits.

The client IP is request.client.host. Behind Caddy it is the real visitor IP:
Caddy resolves it from Cloudflare (trusted_proxies, CF-Connecting-IP) and sends
it as X-Forwarded-For, which uvicorn applies (--forwarded-allow-ips in startup.sh).

A whole classroom often shares one public IP (school NAT): per-IP limits are
therefore generous, and the strict limit is per e-mail address (failed logins).
"""

import math
import threading
import time
from collections import deque
from collections.abc import Callable

from fastapi import HTTPException, Request, status

from app.core.config import settings


class SlidingWindowLimiter:
    """At most `max_events` events per key within the last `window_seconds`."""

    def __init__(self, max_events: int, window_seconds: float, clock: Callable[[], float] = time.monotonic):
        self.max_events = max_events
        self.window_seconds = window_seconds
        self._clock = clock
        self._events: dict[str, deque[float]] = {}
        self._lock = threading.Lock()  # sync endpoints run in a thread pool
        self._calls = 0

    def _prune(self, key: str, now: float) -> deque[float] | None:
        events = self._events.get(key)
        if events is None:
            return None
        while events and events[0] <= now - self.window_seconds:
            events.popleft()
        if not events:
            del self._events[key]
            return None
        return events

    def _sweep(self, now: float) -> None:
        # Drop expired keys now and then so memory stays bounded
        for key in list(self._events):
            self._prune(key, now)

    def retry_after(self, key: str) -> int:
        """Seconds until `key` may try again; 0 if it is under the limit."""
        with self._lock:
            now = self._clock()
            events = self._prune(key, now)
            if events is None or len(events) < self.max_events:
                return 0
            return max(1, math.ceil(events[0] + self.window_seconds - now))

    def hit(self, key: str) -> None:
        """Record one event for `key`."""
        with self._lock:
            now = self._clock()
            self._calls += 1
            if self._calls % 1000 == 0:
                self._sweep(now)
            self._events.setdefault(key, deque()).append(now)

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._events.clear()
            else:
                self._events.pop(key, None)


# Failed logins for one e-mail address, from any IP (password guessing on one account)
login_failures_per_email = SlidingWindowLimiter(
    settings.AUTH_LOGIN_MAX_FAILURES_PER_EMAIL, settings.AUTH_RATE_WINDOW_SECONDS
)
# Failed logins from one IP, any address (credential stuffing)
login_failures_per_ip = SlidingWindowLimiter(
    settings.AUTH_LOGIN_MAX_FAILURES_PER_IP, settings.AUTH_RATE_WINDOW_SECONDS
)
# Accounts created from one IP (a class registering together must still fit)
registrations_per_ip = SlidingWindowLimiter(
    settings.AUTH_REGISTER_MAX_PER_IP, settings.AUTH_REGISTER_WINDOW_SECONDS
)

ALL_LIMITERS = (login_failures_per_email, login_failures_per_ip, registrations_per_ip)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def raise_if_limited(*checks: tuple[SlidingWindowLimiter, str]) -> None:
    """429 with Retry-After if any (limiter, key) pair is over its limit."""
    wait = max((limiter.retry_after(key) for limiter, key in checks), default=0)
    if wait:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many attempts. Try again in {wait} seconds.",
            headers={"Retry-After": str(wait)},
        )


def reset_all() -> None:
    for limiter in ALL_LIMITERS:
        limiter.reset()
