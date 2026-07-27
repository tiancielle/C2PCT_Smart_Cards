# C2PCT Card Deck - Beta Release (Phase 1)

## Overview
The C2PCT (CHAABI) Card Deck is an interactive web platform designed to help users apply Computational Thinking to complex problem-solving. This tool guides participants through a structured exploration of their problems—focusing on framing, assumptions, and constraints—before any technical design begins. 

## Beta Scope (Phase 1)
The primary objective of this beta release is **Data Collection**. Before implementing AI agents (Phase 2), we need to capture how human users naturally interact with the methodology, the types of questions they ask, and their perceived cognitive load.

### Core Beta Workflow
1. **Landing Page:** Introduces the C2PCT method and the purpose of the cards.
2. **Session Initialization:** An anonymous `session_id` is generated upon clicking "Get Started".
3. **Card Interface:** Users are presented with one card at a time based on the C2PCT phases (Problem-Focused, Solution-Focused, Continuous Development).
4. **Interaction Tracking:** Users rate the card (Like/Dislike), choose to get a "New Card", or proceed to the "Next Step".
5. **Data Export:** The entire chronological sequence of interactions, timestamps, and ratings is saved to the database and exportable as a structured JSON file.

## Setup Instructions (Local Development)
1. Ensure Docker and Docker Compose are installed.
2. Clone the repository.
3. Copy `.env.example` to `.env` in both `frontend` and `backend` directories.
4. Run `docker-compose up --build` from the root directory.
5. Access the frontend at `http://localhost:3000` and backend API docs at `http://localhost:8000/docs`.