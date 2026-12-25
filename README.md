# C2PCT Smart Cards

A research web platform for applying **Computational Thinking (C2PCT)** to complex problems. Participants work through **7 phases** (decks A–G) of strategy cards, alone or as a group, with optional AI coaching. Every answer, rating and evaluation is stored for research and exported as a CSV.

Handing the project over to a new team? Read **[README_DEPLOIEMENT.md](README_DEPLOIEMENT.md)** (in French): local install, variables, server setup, continuous deployment, backups and restores.

---

## Features

**Card sessions**
- 7 phases: Understand · Decompose · Structure · Transfer & Generalize · Communicate · Evaluate & Improve · Metacognition.
- **Individual sessions**, with or without an account: answer cards, rate them (like/dislike) and rate each phase's difficulty. Confidence is asked before and after; satisfaction, cognitive load and a reflection at the end.
- **Group sessions** inside a workshop, in real time over WebSockets:
  - The host (workshop owner) draws cards. Members write a shared answer, then justify it and vote to move to the next phase.
  - A teacher/admin host can force the next phase.
  - Late joiners catch up automatically: current card, who's online, chat history.
  - Each member's answers are saved after every card.
  - At the end, every member fills in a final evaluation and sees their own answers, the group's answers and the collective AI synthesis. The host generates and saves the synthesis.
- UI in **English, French, Spanish, Arabic** (RTL).

**AI agents**: LLM provider chosen by `LLM_PROVIDER` (`mistral`, `ollama`, `fake`; empty = static fallback messages)
- **Facilitator**: welcome message at each phase.
- **Coach / Creativity**: Socratic dialogue about a strategy or card.
- **Group synthesis**: summary of a group session.
- **Observer**: after a session, extracts cognitive indicators (strategies, biases, stagnation, breakthroughs) for researchers.
- Every agent replies in the user's interface language. Without an LLM configured, agents show a plain fallback message and the Observer saves nothing.

**Roles**
| Role | Can do |
|---|---|
| `participant` (default) | Play sessions, join workshops, accept/decline workshop and teacher invitations, leave a teacher |
| `teacher` | Everything above, plus: invite students (they must accept), invite students to workshops, force the pace in group sessions, see stats, CSV, each accepted student's **answer history** and the **session library** (saved syntheses + answers), all for **sessions run in their own workshops only** |
| `admin` | Everything, plus: manage users (create/edit/delete/change role), any user's answer history, the full session library (and can regenerate any synthesis), manage cards, global stats, CSV + Excel export of all data |

Anyone can create a workshop and becomes its owner/host. Only the owner can start sessions in it.

**Research export** (`/admin` → CSV / Excel)
- One row per answered card. `row_type` is `individual_answer` or `group_answer`.
- **Pseudonymous:** no emails or account IDs. Each person gets a stable `participant_code`, derived from `SECRET_KEY`.
- Includes:
  - **session:** mode, status, scenario, workshop, timings;
  - **participant profile:** role, discipline, level, AI and research experience, country, language, group join time;
  - **card:** id, phase, question, answered time, position in the sequence;
  - **answer:** rating, time spent, answer, questions, AI reply;
  - **group:** answer, justification, phase outcome, saved synthesis;
  - **evaluations:** phase difficulty, pre/post confidence, satisfaction, cognitive load, reflection. Group members' evaluations are their own, never the host's.

---

## Architecture

```
Browser ──► Caddy (HTTPS, one domain) ──► Next.js frontend      (everything else)
                                     └──► FastAPI backend       (/api/*, /auth/*, /health,
                                            │  gunicorn, 1 worker  WebSocket /api/ws/...)
                                            ▼
           worker (python -m app.worker) ◄─► PostgreSQL 16 ◄── backend
           LLM provider: Mistral (or Ollama locally), via LLM_PROVIDER
All services run in Docker containers (docker-compose.yml locally, docker-compose.prod.yml on the server).
```

| Part | Stack |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, Tailwind 4, Zustand, next-intl |
| Backend | FastAPI, SQLAlchemy 2, Alembic, Pydantic 2, LangChain |
| Database | PostgreSQL 16 (Docker container `db`) |
| Auth | The app's own JWT (bcrypt passwords in the `users` table). |

**Live group-session state** (phase, card, votes, chat, who's online) is held by the server and written to the `group_session_states` table on every change, so a backend restart loses nothing: browsers reconnect automatically and receive the current state. Answers, group answers, evaluations and the synthesis are written to the session as it goes. The backend runs **one worker** (`startup.sh`): all WebSocket connections live in that process.

### Repository layout

```
backend/
  app/
    main.py              FastAPI app, routers, CORS
    core/                config, JWT/passwords, background tasks, WebSocket manager, group_state (live sessions)
    api/                 router (sessions, cards, AI), auth, admin, teacher, workshop, ws_router, export
    agents/              LLM factory, prompts, facilitator/coach/creativity/summary, observer
    db/                  models, CRUD, seed (cards)
    schemas/             Pydantic request/response models
  alembic/versions/      database migrations
  scripts/               make_admin, make_teacher, delete_fake_insights
  tests/                 pytest suite (SQLite in-memory)
  app/worker.py          background worker: runs the background_tasks queue (Observer, e-mails)
  startup.sh             container start: alembic upgrade head, then gunicorn
frontend/
  src/app/[locale]/      pages: landing, login, register, dashboard, cards, complete, group,
                         workshop/[id], admin (stats/export), admin/users, admin/cards, admin/workshops
  src/components/        chat drawers, GroupResults (group end page), CountrySelect, …
  src/store/             Zustand stores (auth, solo session, group session, group WebSocket)
  src/lib/api.ts         all API calls
  messages/              translations: en, fr, es, ar
.github/workflows/       ci.yml (lint, build, tests, migrations on an empty Postgres), deploy.yml (images + SSH deploy)
deploy/                  server scripts: setup-server, deploy (with rollback), backup, restore
docker-compose.yml       local stack: db, backend, worker, frontend (+ ollama with --profile ollama)
docker-compose.prod.yml  server stack: caddy, frontend, backend, worker, db (images from ghcr.io)
Caddyfile                reverse proxy rules, HSTS and CSP headers
.env.example             variables for both compose files
```

### Where data lives

Everything is in PostgreSQL. A session's answers live in `sessions.card_sequence` (JSONB), which holds a list of entries:

| Entry | Meaning |
|---|---|
| *(no `type`)* | A card interaction. In group sessions it carries the member's `user_id`. |
| `phase_evaluation` | Phase difficulty rating (individual sessions) |
| `group_card` | The group's shared answer, justification and outcome for one card |
| `member_evaluation` | A group member's final evaluation |
| `group_summary` | The host's saved AI synthesis |

Other tables:
- `users`, `workshops`, `workshop_participants`, `workshop_invitations`
- `teacher_students` (`status`: `pending`/`accepted`)
- `session_participants` (group join times)
- `cards`
- `cognitive_events` (Observer output)
- `agent_conversations` / `agent_messages`
- `audio_recordings` (files are stored on disk under `AUDIO_STORAGE_DIR`; transcription is not implemented)

---

## Local development

**Requirements:** Docker, *or* Python 3.11+, Node 20+ and PostgreSQL.

### Option A: Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

- Frontend: http://localhost:3000, API docs: http://localhost:8000/docs (ports: `FRONTEND_PORT`, `BACKEND_PORT` in `.env`)
- Postgres is published on host port **5433** (`DB_PORT`).
- Migrations run automatically when the backend container starts; the worker starts once the backend is healthy.
- Local LLM: set `LLM_PROVIDER=ollama` and run `docker compose --profile ollama up --build`.

Seed the cards once:

```bash
docker compose exec backend python -m app.db.seed
```

### Option B: run each part yourself

Backend (Postgres must be running and `DATABASE_URL` set in `backend/.env`):

```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
python -m app.db.seed
uvicorn app.main:app --reload --port 8000
```

Frontend:

```bash
cd frontend
npm ci
npm run dev
```

### Accounts and roles

Register in the app, then promote the account from `backend/` (venv active):

```bash
python -m scripts.make_admin you@example.com
```
```bash
python -m scripts.make_teacher teacher@example.com
```

After that, admins can change roles from **Admin → Manage Users**.

### Tests

```bash
cd backend && source venv/bin/activate && python -m pytest -q
```

The suite uses an in-memory SQLite database and never touches the database in `.env`.

```bash
cd frontend && npx tsc --noEmit && npm run lint && npm test
```

---

## Configuration

### Backend (root `.env` with Docker Compose, or `backend/.env` outside Docker)

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres URL. Set by the compose files from `POSTGRES_*`; set it yourself only outside Docker. |
| `SECRET_KEY` | **yes in prod** | JWT key, and the key behind `participant_code`. With `APP_ENV=production` the API refuses to start without it. Elsewhere a random key is used: everyone is logged out on each restart and export codes change. Generate with `openssl rand -hex 32`. |
| `ALLOWED_ORIGINS_STR` | yes | Comma-separated frontend URLs (CORS). |
| `APP_ENV` | yes | `development` · `staging` · `production` (production: API docs off) |
| `AUTH_*` | no | Attempt limits on `/auth` (see README_DEPLOIEMENT.md §7). Over the limit: 429 + `Retry-After`. |
| `LLM_PROVIDER` | no | `mistral` · `ollama` · `fake` (tests). Empty = no AI, static fallback messages. |
| `LLM_MODEL` | no | Empty = provider default (`mistral-small-latest`, `gemma2:2b`). |
| `LLM_MAX_TOKENS`, `LLM_TIMEOUT_SECONDS`, `LLM_MAX_RETRIES` | no | Limits for every AI call (defaults 1024, 60 s, 1 retry). |
| `MISTRAL_API_KEY`, `MISTRAL_ENDPOINT` | if mistral | |
| `OLLAMA_BASE_URL` | if ollama | |
| `AUDIO_STORAGE_DIR` | no | Persistent folder for recordings (default `data/audio`; mount a volume in Docker). |
| `AUDIO_MAX_BYTES`, `AUDIO_ALLOWED_TYPES_STR` | no | Upload limits (default 10 MB; webm, ogg, mpeg, mp4, wav). Larger → 413, other types → 415. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no | Default 1440 (24 h). |

### Frontend (`frontend/.env`, or Docker build arguments)

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend URL, no trailing slash. Baked in at build time, so rebuild after changing it. Empty = same origin (production behind Caddy). |
| `NEXT_PUBLIC_WS_URL` | Optional. Defaults to the API URL with `http(s)` → `ws(s)`, or to the page's host. |

---

## Deployment

Docker containers on a European server, behind Cloudflare and Caddy. After a merge on
`master` and a green CI, `.github/workflows/deploy.yml` builds the images (ghcr.io, tagged
by commit SHA) and deploys them to staging; production is deployed by hand
(workflow_dispatch) through a protected environment. Each deploy takes a database dump,
checks `/health` for 60 s and rolls back automatically on failure. Nightly encrypted
backups go to S3. Full procedure: [README_DEPLOIEMENT.md](README_DEPLOIEMENT.md).

---

## Known limitations

- Live group sessions are limited to one backend process (one gunicorn worker); the state itself survives restarts.
- Audio recordings are stored but never transcribed.
- Older sessions, saved before group answers and per-member saving existed, show `participant_code = unknown` for group rows and have no group answers.
