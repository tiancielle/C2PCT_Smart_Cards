"""
LLM factory — returns the configured ChatModel instance.

Environment logic (controlled by APP_ENV):
  - "development" → Ollama + gemma2:2b (local, free)
  - "staging"     → Groq   + gemma2-9b-it (cloud, free tier, fast)
  - "production"  → Google Gemini (cloud, paid)
"""

from __future__ import annotations

import logging

from langchain_core.language_models import BaseChatModel

from app.core.config import settings

logger = logging.getLogger(__name__)


def get_llm() -> BaseChatModel | None:
    """
    Return a configured LLM instance based on APP_ENV.

    - development → ChatOllama (gemma2:2b, local, free)
    - staging     → ChatGroq  (gemma2-9b-it, cloud, free tier)
    - production  → ChatGoogleGenerativeAI (gemini, cloud)
    - returns None if the provider can't be initialized
    """
    if settings.APP_ENV == "production":
        return _get_gemini()
    elif settings.APP_ENV == "staging":
        return _get_groq()
    else:
        return _get_ollama()


def _get_ollama() -> BaseChatModel | None:
    """Local Gemma2 via Ollama — zero cost, zero latency, M1-friendly."""
    try:
        from langchain_ollama import ChatOllama

        llm = ChatOllama(
            model=settings.OLLAMA_MODEL,
            base_url=settings.OLLAMA_BASE_URL,
            temperature=settings.LLM_TEMPERATURE,
        )
        logger.info(
            f"LLM initialized: Ollama ({settings.OLLAMA_MODEL}) "
            f"at {settings.OLLAMA_BASE_URL}"
        )
        return llm
    except Exception as e:
        logger.error(f"Failed to initialize Ollama LLM: {e}")
        logger.warning(
            "Make sure Ollama is running (`ollama serve`) "
            f"and the model is pulled (`ollama pull {settings.OLLAMA_MODEL}`)."
        )
        return None


def _get_gemini() -> BaseChatModel | None:
    """Google Gemini — used in production only."""
    if not settings.GOOGLE_API_KEY or settings.GOOGLE_API_KEY == "your-google-api-key-here":
        logger.warning(
            "GOOGLE_API_KEY is not configured. "
            "The AI coach will use mocked feedback. "
            "Set GOOGLE_API_KEY in .env to enable real LLM responses."
        )
        return None

    try:
        from langchain_google_genai import ChatGoogleGenerativeAI

        llm = ChatGoogleGenerativeAI(
            model=settings.LLM_MODEL,
            google_api_key=settings.GOOGLE_API_KEY,
            temperature=settings.LLM_TEMPERATURE,
        )
        logger.info(f"LLM initialized: Gemini ({settings.LLM_MODEL})")
        return llm
    except Exception as e:
        logger.error(f"Failed to initialize Gemini LLM: {e}")
        return None


def _get_groq() -> BaseChatModel | None:
    """Groq cloud inference — used in staging (free tier, very fast)."""
    key = settings.GROQ_API_KEY

    if not key or key == "your-groq-api-key-here":
        logger.warning(
            "GROQ_API_KEY is not configured or is a placeholder. "
            "Falling back to Ollama. "
            "Get a free key at https://console.groq.com and set GROQ_API_KEY in .env."
        )
        return _get_ollama()

    # Log key prefix for quick diagnostics (never log full keys)
    key_preview = key[:8] + "..." if len(key) > 8 else "(short key?)"
    logger.info(f"GROQ_API_KEY detected (prefix: {key_preview}), model={settings.GROQ_MODEL}")

    try:
        from langchain_groq import ChatGroq

        llm = ChatGroq(
            model=settings.GROQ_MODEL,
            api_key=key,
            temperature=settings.LLM_TEMPERATURE,
        )
        logger.info(f"LLM initialized: Groq ({settings.GROQ_MODEL})")
        return llm
    except Exception as e:
        logger.error(
            f"Failed to initialize Groq LLM: {type(e).__name__}: {e}",
            exc_info=True,
        )
        return None
