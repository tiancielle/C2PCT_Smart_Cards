# System Architecture & Tech Stack

## Tech Stack Overview
The platform is decoupled into a modern frontend and a scalable, AI-ready backend to ensure a smooth transition to Phase 2 (LangGraph AI Integration).

*   **Frontend:** Next.js 14+ (React, TypeScript, App Router)
*   **Styling:** Tailwind CSS, Framer Motion (for card animations), Shadcn UI
*   **Backend:** FastAPI (Python 3.11+)
*   **Database:** PostgreSQL (with JSONB support for session sequences)
*   **Caching/State:** Redis (for session state and future LangGraph checkpointing)
*   **Containerization:** Docker & Docker Compose

## System Design
1.  **Client Layer (Next.js):** Manages the UI state, timer for cognitive load estimation, and triggers API calls. State is managed locally (e.g., Zustand) to ensure smooth transitions between cards without waiting for network responses on every micro-interaction.
2.  **API Layer (FastAPI):** Handles session creation, validates incoming data using Pydantic, and stores the user's journey. 
3.  **Data Layer (PostgreSQL):** Uses relational tables for core entities (`sessions`, `cards`) and leverages `JSONB` columns to store the flexible arrays of user interactions (`card_sequence`), ensuring the schema doesn't break when new data points are tracked.

## High-Level Directory Structure
(Refer to the main repository tree for the exact layout).
*   `/frontend`: Next.js web application.
*   `/backend/app/api`: FastAPI endpoints.
*   `/backend/app/db`: SQLAlchemy models and Alembic migrations.
*   `/backend/app/agents`: Reserved directory for LangGraph workflows (Phase 2).