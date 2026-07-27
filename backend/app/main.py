"""
C2PCT Smart Cards - FastAPI Application Entry Point
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.api.router import router
import app.db.models  # noqa: F401 — registers ORM models with Base.metadata

app = FastAPI(
    title="C2PCT Smart Cards API",
    description="Backend API for the C2PCT Card Deck - Phase 1 Beta (Data Collection)",
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# CORS - origins configured via environment variable (no wildcards in production)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


# ─── Routers ──────────────────────────────────────────────────────────────────
app.include_router(router)


@app.get("/health", tags=["Health"])
async def health_check() -> dict[str, str]:
    """Health check endpoint for container orchestration."""
    return {"status": "ok", "service": "c2pct-backend"}
