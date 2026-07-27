# C2PCT Card Deck Beta - Project Plan & Tasks

## 🎯 Project Overview
The C2PCT (CHAABI) Card Deck is an interactive web platform designed to help participants apply Computational Thinking to complex problem-solving. This Phase 1 (Beta) strictly focuses on **Data Collection**. It captures how users interact with the methodology, the types of questions they ask, and their perceived cognitive load, laying the groundwork for AI agent integration (LangGraph) in Phase 2.

## 🛠 Tech Stack
*   **Frontend:** Next.js 14+ (App Router), TypeScript, Tailwind CSS, Framer Motion, Shadcn UI, Zustand.
*   **Backend:** Python 3.11+, FastAPI, SQLAlchemy, Alembic, Pydantic.
*   **Database:** PostgreSQL (using `JSONB` for session interaction data).

## 👤 User Workflow
1. User visits the landing page introducing the cards and C2PCT methodology.
2. User clicks "Get Started" -> system generates an anonymous `session_id` and redirects to the cards page.
3. User sees one card at a time, categorized into three phases: Problem-Focused, Solution-Focused, Continuous Development.
4. On each card, the user can:
    * Click "Like" / "Dislike" (rates usefulness).
    * Click "Give New Card" (skips and shows another card of the same type).
    * Click "Go to Next Step" (moves to the next C2PCT phase).
5. The system tracks the sequence, answers, ratings, and time spent, saving it as structured JSON in the database.

---

## 📋 Task Checklist

### Phase 1: Project Initialization
- [x] Initialize the Next.js 14 project in a `/frontend` directory with TypeScript and Tailwind CSS.
- [x] Initialize the FastAPI project in a `/backend` directory with a virtual environment and `requirements.txt`.
- [x] Set up a `docker-compose.yml` file in the root to spin up a PostgreSQL database.

### Phase 2: Backend (Data Layer & APIs)
- [x] **Database Models:** Create `backend/app/db/models.py`. 
    - Define a `Card` table (id, type/phase, question_text).
    - Define a `Session` table (id, created_at, `card_sequence` as a `JSONB` column to store interactions).
- [x] **Schemas:** Create `backend/app/schemas/session.py`.
    - Define Pydantic models for incoming session interactions (timestamp, card_id, rating, action_taken, time_spent_seconds).
- [x] **Endpoints:** Create `backend/app/api/router.py`.
    - `POST /api/sessions` -> Initializes an anonymous session and returns a UUID.
    - `GET /api/cards` -> Returns the list of cards grouped by phase.
    - `POST /api/sessions/{session_id}/complete` -> Receives the frontend payload and saves the final JSON sequence to the database.

### Phase 3: Frontend (State & UI)
- [x] **State Management:** Create `frontend/src/store/useSessionStore.ts` using Zustand.
    - Track `session_id`, `currentPhase`, `activeCardIndex`, and an array of `userInteractions` (to record likes, dislikes, skips, and time spent).
- [x] **Landing Page:** Create `frontend/src/app/(landing)/page.tsx`.
    - Add a hero section introducing C2PCT.
    - Add a "Get Started" button that triggers the API to create a session, updates Zustand, and pushes the router to `/cards`.
- [x] **Cards Interface:** Create `frontend/src/app/cards/page.tsx`.
    - Implement the UI to display a single card's question.
    - Add buttons: "Like", "Dislike", "Give New Card", and "Go to Next Step".
    - Wire buttons to update the Zustand store.
- [x] **Data Submission:** Create the final submission logic.
    - When the user finishes the last phase, send the Zustand `userInteractions` array to the backend `/complete` endpoint.

### Phase 4: Polish & Handoff
- [x] Add Framer Motion animations to the cards (simple swipe or fade transitions when clicking "Give New Card").
- [x] Ensure all Python and TypeScript code is strictly typed.

---

## 🚨 Strict AI Agent Guidelines
*   **No Raw SQL:** Always use SQLAlchemy ORM.
*   **JSONB for Flexibility:** The interactions array MUST be stored in the PostgreSQL `JSONB` column to allow flexible data collection.
*   **Anonymous Sessions:** Do not implement user authentication. Rely strictly on UUIDs for `session_id`.
*   **Update this File:** As you complete tasks, mark the checkboxes above with an `x`.