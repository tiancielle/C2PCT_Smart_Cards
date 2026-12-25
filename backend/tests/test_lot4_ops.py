"""
Lot 4: attempt limits on /auth and API docs hidden in production.
Fictitious accounts only.
"""

import os
import subprocess
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core import rate_limit
from app.main import app
from app.core.config import settings
from app.core.rate_limit import SlidingWindowLimiter

PASSWORD = "correct-horse-1"
BACKEND_DIR = Path(__file__).resolve().parents[1]


def _register(client: TestClient, email: str, headers: dict | None = None):
    return client.post("/auth/register", json={"email": email, "password": PASSWORD}, headers=headers or {})


def _login(client: TestClient, email: str, password: str, headers: dict | None = None):
    return client.post("/auth/login", json={"email": email, "password": password}, headers=headers or {})


# ─── The limiter itself ──────────────────────────────────────────────────────

class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_sliding_window_blocks_then_frees_after_the_window():
    clock = FakeClock()
    limiter = SlidingWindowLimiter(3, 60, clock=clock)
    for _ in range(3):  # attempts at t=1000, 1010, 1020
        assert limiter.retry_after("k") == 0
        limiter.hit("k")
        clock.now += 10
    clock.now -= 10
    assert limiter.retry_after("k") == 40  # until the t=1000 attempt leaves the window
    assert limiter.retry_after("other") == 0  # keys are independent

    clock.now += 39.5
    assert limiter.retry_after("k") == 1  # rounded up, never 0 while blocked
    clock.now += 0.5
    assert limiter.retry_after("k") == 0
    assert len(limiter._events["k"]) == 2  # the two later attempts still count


def test_expired_keys_are_dropped():
    clock = FakeClock()
    limiter = SlidingWindowLimiter(2, 10, clock=clock)
    limiter.hit("a")
    clock.now += 11
    assert limiter.retry_after("a") == 0
    assert limiter._events == {}


# ─── Login ───────────────────────────────────────────────────────────────────

def test_failed_logins_for_one_address_are_limited(client):
    _register(client, "ada@example.org")
    limit = settings.AUTH_LOGIN_MAX_FAILURES_PER_EMAIL
    for _ in range(limit):
        assert _login(client, "ada@example.org", "wrong-password").status_code == 401

    blocked = _login(client, "ada@example.org", "wrong-password")
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0
    # Even the right password is refused while blocked: guessing gains nothing
    assert _login(client, "ADA@example.org", PASSWORD).status_code == 429
    # Another account from the same IP is not affected
    _register(client, "grace@example.org")
    assert _login(client, "grace@example.org", PASSWORD).status_code == 200


def test_successful_login_clears_the_address_failures(client):
    _register(client, "ada@example.org")
    limit = settings.AUTH_LOGIN_MAX_FAILURES_PER_EMAIL
    for _ in range(limit - 1):
        _login(client, "ada@example.org", "wrong-password")
    assert _login(client, "ada@example.org", PASSWORD).status_code == 200
    for _ in range(limit - 1):
        assert _login(client, "ada@example.org", "wrong-password").status_code == 401


def test_failed_logins_from_one_ip_are_limited_across_addresses(client, monkeypatch):
    monkeypatch.setattr(rate_limit.login_failures_per_ip, "max_events", 3)
    for i in range(3):
        assert _login(client, f"nobody{i}@example.org", "x").status_code == 401
    assert _login(client, "someone-else@example.org", "x").status_code == 429


def test_limits_follow_the_forwarded_client_ip(client, monkeypatch):
    """Behind Caddy every request comes from the proxy: the limit must use the visitor IP.

    In the container, uvicorn (gunicorn --forwarded-allow-ips "*") wraps the app in
    this same middleware; Caddy sets X-Forwarded-For to the visitor IP.
    """
    monkeypatch.setattr(rate_limit.login_failures_per_ip, "max_events", 2)
    proxied = TestClient(ProxyHeadersMiddleware(app, trusted_hosts="*"))  # DB override from `client`
    visitor_a = {"X-Forwarded-For": "203.0.113.10"}
    visitor_b = {"X-Forwarded-For": "203.0.113.20"}
    for i in range(2):
        assert _login(proxied, f"a{i}@example.org", "x", visitor_a).status_code == 401
    assert _login(proxied, "a9@example.org", "x", visitor_a).status_code == 429
    assert _login(proxied, "b0@example.org", "x", visitor_b).status_code == 401


# ─── Register ────────────────────────────────────────────────────────────────

def test_registrations_from_one_ip_are_limited(client, monkeypatch):
    monkeypatch.setattr(rate_limit.registrations_per_ip, "max_events", 2)
    assert _register(client, "s1@example.org").status_code == 201
    assert _register(client, "s2@example.org").status_code == 201
    res = _register(client, "s3@example.org")
    assert res.status_code == 429
    assert "Retry-After" in res.headers


def test_default_limits_let_a_whole_class_register_and_log_in(client):
    """30 students behind one school IP must not be blocked."""
    for i in range(30):
        assert _register(client, f"student{i}@example.org").status_code == 201
    for i in range(30):
        assert _login(client, f"student{i}@example.org", PASSWORD).status_code == 200


# ─── API docs ────────────────────────────────────────────────────────────────

def _docs_status(app_env: str) -> str:
    """Status codes of the docs routes in a fresh interpreter (routes are built at import)."""
    code = (
        "from fastapi.testclient import TestClient\n"
        "from app.main import app\n"
        "c = TestClient(app)\n"  # no 'with': no lifespan, no database needed
        "print([c.get(p).status_code for p in ('/docs', '/redoc', '/openapi.json', '/health')])\n"
    )
    env = {
        **os.environ,
        "APP_ENV": app_env,  # wins over backend/.env
        "SECRET_KEY": "test-only-not-a-real-secret",
        "LLM_PROVIDER": "fake",
    }
    out = subprocess.run(
        [sys.executable, "-c", code], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, timeout=120
    )
    assert out.returncode == 0, out.stderr
    return out.stdout.strip().splitlines()[-1]


def test_docs_are_hidden_in_production():
    assert _docs_status("production") == "[404, 404, 404, 200]"


def test_docs_are_served_outside_production():
    assert _docs_status("development") == "[200, 200, 200, 200]"
    assert _docs_status("staging") == "[200, 200, 200, 200]"
