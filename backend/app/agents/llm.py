"""
LLM factory — returns the configured chat model, shared by every agent.

The provider is chosen by LLM_PROVIDER (not by APP_ENV):
  - "mistral" → Mistral AI cloud API (MISTRAL_API_KEY, MISTRAL_ENDPOINT)
  - "ollama"  → local Ollama server (OLLAMA_BASE_URL)
  - "fake"    → fixed replies, no network (tests, CI, demos)
  - ""        → no LLM: callers fall back to their static messages

LLM_MODEL picks the model (empty → DEFAULT_MODELS[provider]). Every client gets the same
limits: LLM_MAX_TOKENS per reply, LLM_TIMEOUT_SECONDS per call, LLM_MAX_RETRIES extra attempts.
"""

from __future__ import annotations

import logging

from langchain_core.language_models import BaseChatModel
from langchain_core.runnables import Runnable

from app.core.config import settings

logger = logging.getLogger(__name__)

DEFAULT_MODELS: dict[str, str] = {
    "mistral": "mistral-small-latest",
    "ollama": "gemma2:2b",
    "fake": "fake",
}

FAKE_REPLY = "This is a fixed reply from the fake LLM provider."

# One client per configuration, reused across requests
_cache: dict[tuple, Runnable | None] = {}


def _config_key() -> tuple:
    return (
        settings.LLM_PROVIDER.strip().lower(),
        settings.LLM_MODEL,
        settings.LLM_TEMPERATURE,
        settings.LLM_MAX_TOKENS,
        settings.LLM_TIMEOUT_SECONDS,
        settings.LLM_MAX_RETRIES,
        settings.MISTRAL_API_KEY,
        settings.MISTRAL_ENDPOINT,
        settings.OLLAMA_BASE_URL,
    )


def get_llm() -> Runnable | None:
    """
    Return the shared chat model for the configured provider, or None if no LLM is
    configured or it can't be initialized. The result supports .invoke / .ainvoke and
    returns a message with .content, like a LangChain chat model.
    """
    key = _config_key()
    if key not in _cache:
        _cache[key] = _build()
    return _cache[key]


def _build() -> Runnable | None:
    provider = settings.LLM_PROVIDER.strip().lower()
    if not provider:
        logger.warning("LLM_PROVIDER is not set: AI agents will use their static fallback messages.")
        return None

    builders = {"mistral": _get_mistral, "ollama": _get_ollama, "fake": _get_fake}
    if provider not in builders:
        logger.error(f"Unknown LLM_PROVIDER={provider!r}. Expected one of: {', '.join(builders)}.")
        return None

    model = settings.LLM_MODEL or DEFAULT_MODELS[provider]
    try:
        llm = builders[provider](model)
    except Exception as e:
        logger.error(f"Failed to initialize LLM provider {provider!r}: {type(e).__name__}: {e}")
        return None
    if llm is None:
        return None

    logger.info(f"LLM initialized: {provider} ({model})")
    if settings.LLM_MAX_RETRIES > 0:
        return llm.with_retry(stop_after_attempt=1 + settings.LLM_MAX_RETRIES)
    return llm


def _get_mistral(model: str) -> BaseChatModel | None:
    if not settings.MISTRAL_API_KEY:
        logger.warning("LLM_PROVIDER=mistral but MISTRAL_API_KEY is empty: using static fallback messages.")
        return None

    from langchain_mistralai import ChatMistralAI

    return ChatMistralAI(
        model=model,
        api_key=settings.MISTRAL_API_KEY,
        endpoint=settings.MISTRAL_ENDPOINT,
        temperature=settings.LLM_TEMPERATURE,
        max_tokens=settings.LLM_MAX_TOKENS,
        timeout=int(settings.LLM_TIMEOUT_SECONDS),
        max_retries=0,  # retries are handled once, by with_retry() above
    )


def _get_ollama(model: str) -> BaseChatModel:
    from langchain_ollama import ChatOllama

    return ChatOllama(
        model=model,
        base_url=settings.OLLAMA_BASE_URL,
        temperature=settings.LLM_TEMPERATURE,
        num_predict=settings.LLM_MAX_TOKENS,
        client_kwargs={"timeout": settings.LLM_TIMEOUT_SECONDS},
    )


def _get_fake(model: str) -> BaseChatModel:
    from langchain_core.language_models.fake_chat_models import FakeListChatModel

    return FakeListChatModel(responses=[FAKE_REPLY])
