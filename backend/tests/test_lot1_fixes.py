"""
Tests for the blocking fixes: LLM provider selection (B1), SECRET_KEY in production (D2),
audio upload limits and storage (D5).
"""

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.agents import llm as llm_module
from app.core.config import Settings, settings


# ─── B1: get_llm() is chosen by LLM_PROVIDER ──────────────────────────────────

@pytest.fixture
def provider(monkeypatch):
    """Set LLM settings for one test; get_llm() builds a new client per configuration."""
    def set_provider(name: str, **extra):
        monkeypatch.setattr(settings, "LLM_PROVIDER", name)
        for key, value in extra.items():
            monkeypatch.setattr(settings, key, value)
    return set_provider


def test_no_provider_means_no_llm(provider):
    provider("")
    assert llm_module.get_llm() is None


def test_unknown_provider_means_no_llm(provider):
    provider("gemini")
    assert llm_module.get_llm() is None


def test_mistral_without_key_means_no_llm(provider):
    provider("mistral", MISTRAL_API_KEY="")
    assert llm_module.get_llm() is None


def test_fake_provider_returns_fixed_reply(provider):
    provider("fake")
    reply = llm_module.get_llm().invoke("hello")
    assert reply.content == llm_module.FAKE_REPLY


def test_client_is_reused_for_the_same_configuration(provider):
    provider("fake")
    assert llm_module.get_llm() is llm_module.get_llm()


def test_mistral_client_gets_limits_and_one_retry(provider):
    provider(
        "mistral", MISTRAL_API_KEY="test-key-not-real", LLM_MODEL="",
        LLM_MAX_TOKENS=321, LLM_TIMEOUT_SECONDS=12, LLM_MAX_RETRIES=1,
    )
    wrapped = llm_module.get_llm()
    assert wrapped.max_attempt_number == 2  # first call + one retry
    chat = wrapped.bound
    assert chat.model == llm_module.DEFAULT_MODELS["mistral"]
    assert chat.max_tokens == 321
    assert chat.timeout == 12


def test_facilitator_uses_the_configured_provider(client: TestClient, provider):
    provider("fake")
    session_id = client.post("/api/sessions").json()["session_id"]
    response = client.post(f"/api/sessions/{session_id}/agent/facilitator", json={"current_phase": "understand"})
    assert response.status_code == 200
    assert response.json()["message"] == llm_module.FAKE_REPLY


# ─── D2: production refuses to start without SECRET_KEY ───────────────────────

def test_production_requires_secret_key():
    with pytest.raises(ValidationError, match="SECRET_KEY must be set"):
        Settings(_env_file=None, APP_ENV="production", SECRET_KEY="")


def test_production_starts_with_secret_key():
    s = Settings(_env_file=None, APP_ENV="production", SECRET_KEY="x" * 64)
    assert s.SECRET_KEY == "x" * 64


def test_development_tolerates_missing_secret_key():
    assert Settings(_env_file=None, APP_ENV="development", SECRET_KEY="").SECRET_KEY == ""


# ─── D5: audio upload limits and persistent storage ───────────────────────────

@pytest.fixture
def audio_dir(tmp_path, monkeypatch):
    target = tmp_path / "audio"
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(target))
    return target


def _upload(client: TestClient, content: bytes, content_type: str, filename: str = "rec.webm"):
    session_id = client.post("/api/sessions").json()["session_id"]
    return client.post(
        f"/api/sessions/{session_id}/audio",
        files={"file": (filename, content, content_type)},
    )


def test_audio_is_saved_in_the_storage_dir(client: TestClient, audio_dir):
    response = _upload(client, b"fake-audio-bytes", "audio/webm;codecs=opus")
    assert response.status_code == 201
    saved = list(audio_dir.iterdir())
    assert len(saved) == 1
    assert saved[0].suffix == ".webm"
    assert saved[0].read_bytes() == b"fake-audio-bytes"


def test_audio_extension_ignores_the_client_file_name(client: TestClient, audio_dir):
    response = _upload(client, b"x", "audio/ogg", filename="../../evil.sh")
    assert response.status_code == 201
    assert [p.suffix for p in audio_dir.iterdir()] == [".ogg"]


def test_audio_wrong_type_is_rejected_with_415(client: TestClient, audio_dir):
    response = _upload(client, b"#!/bin/sh", "application/x-sh", filename="x.sh")
    assert response.status_code == 415
    assert not audio_dir.exists() or not any(audio_dir.iterdir())


def test_audio_too_large_is_rejected_with_413(client: TestClient, audio_dir, monkeypatch):
    monkeypatch.setattr(settings, "AUDIO_MAX_BYTES", 10)
    response = _upload(client, b"x" * 11, "audio/webm")
    assert response.status_code == 413
    assert not audio_dir.exists() or not any(audio_dir.iterdir())


def test_audio_at_the_size_limit_is_accepted(client: TestClient, audio_dir, monkeypatch):
    monkeypatch.setattr(settings, "AUDIO_MAX_BYTES", 10)
    assert _upload(client, b"x" * 10, "audio/webm").status_code == 201


# ── Lot 1 bis: the audio response does not leak the server path ─────────────

def test_audio_response_returns_a_file_name_not_the_server_path(client: TestClient, audio_dir):
    response = _upload(client, b"fake-audio-bytes", "audio/webm")
    assert response.status_code == 201
    body = response.json()
    assert "file_path" not in body
    assert body["recording_id"]
    saved = list(audio_dir.iterdir())
    assert body["filename"] == saved[0].name
    assert "/" not in body["filename"] and "\\" not in body["filename"]
