# C2PCT Smart Cards Project Documentation

This documentation provides an in-depth technical overview of the C2PCT (CHAABI) Card Deck application, structured for new developers joining the project.

## Project Overview

The C2PCT Card Deck is an interactive web platform designed to facilitate Computational Thinking in problem-solving. It uses a phased card-based approach (7 phases) to guide users through problem exploration and solution framing.

## Architecture

The project follows a decoupled architecture:
- **Backend:** FastAPI (Python) serving REST/WS APIs, with PostgreSQL (SQLAlchemy) as the database.
- **Frontend:** Next.js (TypeScript) application, utilizing Zustand for client-side state management and persistence.

---

## Backend Documentation (`/backend`)

The backend is organized into standard FastAPI modules.

### Core Structure
- `app/main.py`: Entry point for the application. Configures FastAPI, CORS, and registers various routers (API, Auth, WS, Admin, Workshop).
- `app/core/`: Application settings (`settings`), Redis management, and utility classes.
- `app/api/`: API route handlers, organized by functionality (auth, sessions, cards, administration).
- `app/db/`: Database models (`models.py`) and seeding logic (`seed.py`).

### Data Models (`app/db/models.py`)
The application heavily uses SQLAlchemy to define the database schema:
- **Card**: Represents the individual problem-solving cards.
- **User**: Defines users and their roles within the platform.
- **Session**: Tracks user interactions and progress through the 7 phases.
- **CognitiveEvent**: Logs specific user interactions (e.g., rating, phase transition) for research.
- **Workshop/Participation**: Supports collaborative workshops/group modes.

### Key Routers
- `/api`: General card interactions and session management.
- `/auth`: User registration, login, and profile management.
- `/ws`: WebSocket endpoints for real-time collaboration.
- `/admin`: Administrative tools for system management.

---

## Frontend Documentation (`/frontend`)

The frontend is a Next.js (React) application.

### State Management (`/frontend/src/store/useSessionStore.ts`)
The application relies on `Zustand` for state management, configured to persist state to `localStorage`.
- **Key State Properties:**
  - `sessionId`: Unique identifier for the user session.
  - `currentPhase`: The current C2PCT phase (e.g., "understand", "decompose").
  - `phaseCardIndices`: Tracks progress independently within each phase.
  - `cards`: Loaded card deck structure.
  - `userInteractions`: Log of all user ratings and answers.

### Application Structure (`/frontend/src/app`)
- The UI follows the App Router pattern.
- Routes are organized by locale (e.g., `/[locale]/cards`).
- Pages rely on components that consume `useSessionStore` to maintain the user experience across refreshes.

---

## Data Flow & User Interaction

1.  **Initialization:**
    - User lands on the page, and a `session_id` is generated/retrieved.
    - Frontend fetches the card deck from `GET /api/cards`.
2.  **Interaction:**
    - Users move through 7 phases (`understand` → `metacognition`).
    - Interactions (Likes, Dislikes, Answers) are stored in the frontend Zustand store and eventually synchronized with the backend.
3.  **Completion/Export:**
    - Users finish the session. Data is persisted in the database as `CognitiveEvent` and `Session` records, which can be exported for analysis.

---

## Development & Contribution

### Local Setup
1.  Ensure Docker and Docker Compose are installed.
2.  Populate `.env` files in `backend` and `frontend` directories using `.env.example`.
3.  Run `docker-compose up --build` from the root directory.

### Adding New Functionality
- **Database Schema Changes:** Modify `backend/app/db/models.py` and run necessary migrations.
- **API Logic:** Add new endpoints in `backend/app/api/`.
- **Frontend State:** Update `useSessionStore.ts` if the state logic changes.
- **Localization:** Update `frontend/messages/*.json` files to support multiple languages.

---

## Files Index
*(This section covers the most important project files)*

| Path | Description |
| :--- | :--- |
| `backend/app/main.py` | FastAPI application entry point. |
| `backend/app/db/models.py` | Database schema definitions. |
| `frontend/src/store/useSessionStore.ts` | Frontend client-side state management. |
| `frontend/src/app/[locale]/cards/page.tsx` | Main card interaction interface. |
| `docker-compose.yml` | Container orchestration for development. |
| `backend/app/api/admin_router.py` | Administrative API endpoints. |
| `backend/app/db/seed.py` | Database seeding script. |
| `prompts_library.md` | Collection of prompts used by AI features. |
