# C2PCT Smart Cards

A research web platform for applying **Computational Thinking (C2PCT)** to complex problems. Participants work through **7 phases** (decks A–G) of strategy cards, alone or as a group, with optional AI coaching. Every answer, rating and evaluation is stored for research and exported as a CSV.

Handing the project over to a new team? Read **[MIGRATION_GUIDE.md](MIGRATION_GUIDE.md)**.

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

**AI agents**: LLM provider chosen by `APP_ENV`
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
Browser ──► Next.js frontend (Vercel)
              │  REST + WebSocket
              ▼
           FastAPI backend (Azure App Service, gunicorn + uvicorn worker)
              │                         │
              ▼                         ▼
           PostgreSQL (Supabase)     LLM provider (Groq / Gemini / Ollama)
           [Redis — optional, only to scale beyond one worker]
```

| Part | Stack |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, Tailwind 4, Zustand, next-intl |
| Backend | FastAPI, SQLAlchemy 2, Alembic, Pydantic 2, LangChain |
| Database | PostgreSQL 16 (Supabase in production) |
| Auth | The app's own JWT (bcrypt passwords in the `users` table). Supabase Auth is **not** used. |

**Live group-session state** (phase, card, votes, chat, who's online) is held by the server, in memory or in Redis when `REDIS_URL` is reachable. Answers, group answers, evaluations and the synthesis are written to the database as the session goes. In-memory state is lost on a restart; saved data is not. Without Redis, the backend must run **one worker** (the default in `startup.sh`).

### Repository layout

```
backend/
  app/
    main.py              FastAPI app, routers, CORS
    core/                config, JWT/passwords, Redis, WebSocket manager, group_state (live sessions)
    api/                 router (sessions, cards, AI), auth, admin, teacher, workshop, ws_router, export
    agents/              LLM factory, prompts, facilitator/coach/creativity/summary, observer
    db/                  models, CRUD, seed (cards)
    schemas/             Pydantic request/response models
  alembic/versions/      database migrations
  scripts/               make_admin, make_teacher, delete_fake_insights
  tests/                 pytest suite (SQLite in-memory)
  startup.sh             production start command
frontend/
  src/app/[locale]/      pages: landing, login, register, dashboard, cards, complete, group,
                         workshop/[id], admin (stats/export), admin/users, admin/cards, admin/workshops
  src/components/        chat drawers, GroupResults (group end page), CountrySelect, …
  src/store/             Zustand stores (auth, solo session, group session, group WebSocket)
  src/lib/api.ts         all API calls
  messages/              translations: en, fr, es, ar
.github/workflows/       backend deploy to Azure (on push to master)
docker-compose.yml       local stack: Postgres, Redis, Ollama, backend, frontend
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
- `audio_recordings` (files are stored on disk under `AUDIO_UPLOAD_DIR`; transcription is not implemented)

---

## Local development

**Requirements:** Docker, *or* Python 3.11+, Node 20+ and PostgreSQL.

### Option A: Docker Compose

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
docker compose up --build
```

- Frontend: http://localhost:3000
- API docs: http://localhost:8000/docs
- Postgres is published on host port **5433**.
- Migrations run automatically when the backend container starts.

Seed the cards once:

```bash
docker compose exec backend python -m app.db.seed
```

### Option B: run each part yourself

Backend (Postgres must be running and `DATABASE_URL` set in `backend/.env`):

```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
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
cd frontend && npx tsc --noEmit && npm run lint
```

---

## Configuration

### Backend (`backend/.env`, or Azure App settings)

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres URL. For Supabase use the pooler connection string. `?pgbouncer=true` is stripped automatically. |
| `SECRET_KEY` | **yes in prod** | JWT key, and the key behind `participant_code`. If unset, a random key is used: everyone is logged out on each restart and export codes change. Generate with `openssl rand -hex 32`. |
| `ALLOWED_ORIGINS_STR` | yes | Comma-separated frontend URLs (CORS). |
| `APP_ENV` | yes | `development` (Ollama) · `staging` (Groq) · `production` (Gemini) |
| `GROQ_API_KEY`, `GROQ_MODEL` | if staging | |
| `GOOGLE_API_KEY`, `LLM_MODEL` | if production | |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | if development | |
| `REDIS_URL` | no | Only needed to run more than one worker or instance. |
| `WEB_CONCURRENCY` | no | gunicorn workers (default 1). Raise it only with Redis. |
| `AUDIO_UPLOAD_DIR` | no | On Azure use a `/home/...` path so recordings survive restarts. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no | Default 1440 (24 h). |

### Frontend (`frontend/.env`, or Vercel env vars)

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend URL, no trailing slash. Baked in at build time, so redeploy after changing it. |
| `NEXT_PUBLIC_WS_URL` | Optional. Defaults to the API URL with `http(s)` → `ws(s)`. |

`src/utils/supabase/*` are unused helpers. The frontend talks only to the backend.

---

## Deployment (current setup)

| Part | Where | How it deploys |
|---|---|---|
| Frontend | Vercel (root directory `frontend`) | On every push |
| Backend | Azure App Service (Linux, Python 3.12) | GitHub Actions `.github/workflows/master_C2PCT.yml` on push to `master`. It uploads `backend/` as the app root. |
| Database | Supabase PostgreSQL | Migrations run **manually** |

Required Azure settings:
- **Startup Command:** `sh startup.sh`
- **Web sockets:** ON (group sessions)
- **Always On:** ON
- **Built-in CORS:** leave its list **empty**. It overrides the app's own CORS.
- **App settings:** the backend variables above.

Release checklist:
1. If there are new migrations, run `alembic upgrade head` against the production database **before** pushing.
2. Push to `master`. Vercel and Azure both deploy.
3. Check `https://<backend>/health`, then log in on the production frontend URL. Use the Vercel production domain, not a preview URL, because preview URLs aren't in the CORS list.

---

## Known limitations

- No automatic WebSocket reconnect. If a connection drops, refreshing the page restores the session state.
- Live group-session state is lost if the backend restarts mid-session. Answers already saved are kept.
- Audio recordings are stored but never transcribed.
- Older sessions, saved before group answers and per-member saving existed, show `participant_code = unknown` for group rows and have no group answers.
