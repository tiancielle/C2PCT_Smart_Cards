"""
C2PCT Smart Cards - FastAPI Application Entry Point — Phase 2
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import logging

from app.core.config import settings, SECRET_KEY_IS_RANDOM
from app.core.group_state import group_state_store
from app.api.router import router
from app.api.auth_router import router as auth_router
import app.db.models  # noqa: F401 — registers ORM models with Base.metadata

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    if SECRET_KEY_IS_RANDOM and settings.APP_ENV != "development":
        logging.getLogger(__name__).error(
            "SECRET_KEY is not set: using a random key, so logins break on restart and across workers. "
            "Set SECRET_KEY in the environment (.env)."
        )
    # Live group sessions survive a restart (state is in the database), but every
    # connection was dropped: nobody is online until clients reconnect.
    await group_state_store.reset_after_restart()
    yield

app = FastAPI(
    title="C2PCT Smart Cards API",
    description="Backend API for the C2PCT Card Deck — Phase 2 (Multi-user, Auth, Group Mode)",
    version="0.2.0",
    # API docs are off in production (APP_ENV=production): no public map of the API
    docs_url="/docs" if settings.API_DOCS_ENABLED else None,
    redoc_url="/redoc" if settings.API_DOCS_ENABLED else None,
    openapi_url="/openapi.json" if settings.API_DOCS_ENABLED else None,
    lifespan=lifespan,
)

# CORS - origins configured via environment variable (no wildcards in production)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Routers ──────────────────────────────────────────────────────────────────
app.include_router(router)        # /api/* (cards, sessions)
app.include_router(auth_router)   # /auth/register, /auth/login, /auth/me
from app.api.ws_router import router as ws_router
app.include_router(ws_router, prefix="/api") # /api/ws/*
from app.api.admin_router import router as admin_router
app.include_router(admin_router)
from app.api.workshop_router import router as workshop_router
app.include_router(workshop_router, prefix="/api")
from app.api.teacher_router import router as teacher_router
app.include_router(teacher_router)   # /api/teacher/*

@app.get("/health", tags=["Health"])
async def health_check() -> dict[str, str]:
    """Health check endpoint for container orchestration."""
    return {"status": "ok", "service": "c2pct-backend", "version": "0.2.0"}
