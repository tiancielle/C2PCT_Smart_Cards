"""
LLM factory — returns the configured ChatModel instance.

Development: Gemma2 2B via Ollama (local, no API key needed).
Production:  Google Gemini via langchain-google-genai.

The APP_ENV setting controls which provider is used:
  - "development" (default) → Ollama + gemma2:2b
  - "production"            → Google Gemini
"""

from __future__ import annotations

import logging

from langchain_core.language_models import BaseChatModel

from app.core.config import settings

logger = logging.getLogger(__name__)


def get_llm() -> BaseChatModel | None:
    """
    Return a configured LLM instance based on APP_ENV.

    - development → ChatOllama (gemma2:2b, local)
    - production  → ChatGoogleGenerativeAI (gemini, cloud)
    - returns None if the provider can't be initialized
    """
    if settings.APP_ENV == "production":
        return _get_gemini()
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
