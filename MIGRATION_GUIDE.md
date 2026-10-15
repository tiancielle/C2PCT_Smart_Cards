# Migration Guide: Handing C2PCT Over to the Lab

This guide is for the lab team taking over the C2PCT Smart Cards platform. The original developers hand over two things:

1. **The GitHub repository** (code + deployment workflow)
2. **The Supabase database** (all users, sessions, answers and research data)

The lab then hosts everything on **its own accounts and paid plans**: Azure (backend), Vercel (frontend), Supabase (database) and an AI provider. Follow the steps in order. Plan for about half a day, and **one short planned downtime** while the database moves (step 2).

Read the [README](README.md) first for what the app does and how it's built.

---

## 0. What the lab needs before starting

| Account | Used for | Plan to get | Notes |
|---|---|---|---|
| **GitHub organization** | Code, deploy workflow | Free or Team | The repo is transferred into it. |
| **Supabase organization** | PostgreSQL database | **Pro** | Daily backups, no auto-pausing (free projects pause when idle). |
| **Azure subscription** | Backend (App Service) | Pay-as-you-go, App Service plan **Basic B1 or higher** | B1+ is needed for **Always On** and **Web sockets**. Premium v3 adds more headroom. |
| **Vercel team** | Frontend | **Pro** | The free Hobby plan is for personal, non-commercial use only. |
| **AI provider** | Coach, facilitator, synthesis, Observer | Groq (paid tier) **or** Google AI Studio / Gemini (billing enabled) | Pick one (step 5). |

Prices change, so check each provider's current pricing page. The app runs comfortably on the smallest paid tier of each.

**Who should do it:** someone comfortable with a terminal, Git and the Azure portal. You'll run a few commands, which needs Python 3.11+ (step 6).

---

## 1. Transfer the GitHub repository

*Done by the current owner, with a lab org owner.*

1. The lab creates a GitHub organization (or picks an existing one) and invites the current repo owner as a **member**.
2. Current owner: **Repository → Settings → General → Danger Zone → Transfer ownership** to the lab organization.
3. The full history, branches and issues move with it. GitHub redirects the old URL.
4. Afterwards, the lab removes the original developers' access when they're ready.

> The deploy workflow (`.github/workflows/master_C2PCT.yml`) still points at the **old** Azure app and its secret. It's replaced in step 3. Until then, pushes to `master` will fail to deploy. That's expected.

---

## 2. Take over the Supabase database

*Done by the current owner, with a lab org owner. This is the step with downtime.*

The project is **transferred**, not copied, so all data, users and settings stay in place.

1. The lab creates a Supabase organization on the **Pro** plan and invites the current owner as an **Owner**. Supabase requires the person transferring to own both organizations.
2. Current owner: **Project → Settings → General → Transfer project** to the lab organization.
3. **Lab: reset the database password** (Project → Settings → Database). This cuts off anyone holding the old connection string, including the original developers' deployment. **The live app goes down from this moment until step 3 is finished**, so do steps 2–4 together.
4. Copy the new connection string from **Project → Connect**. Use the pooler connection string. This becomes `DATABASE_URL`.
5. Recommended:
   - turn on **Point-in-Time Recovery** if your Pro plan offers it;
   - restrict who in the lab org can open the project. The `users` table contains real emails and password hashes.

Supabase is used **only as a PostgreSQL database**. The app doesn't use Supabase Auth, Storage or its API keys.

---

## 3. Create the backend on Azure

### 3.1 Create the App Service

Azure portal → **Create a resource → Web App**:

| Field | Value |
|---|---|
| Publish | Code |
| Runtime stack | **Python 3.12** |
| Operating system | **Linux** |
| Region | Close to your users (the current one is France Central) |
| Pricing plan | **Basic B1** or higher |

### 3.2 Configure it

**Settings → Configuration → General settings** (on newer portals: **Stack settings**):

| Setting | Value | Why |
|---|---|---|
| Startup Command | `sh startup.sh` | Runs gunicorn with one worker (see step 7 to scale). |
| Web sockets | **On** | Live group sessions use WebSockets. |
| Always On | **On** | Keeps live session state and avoids cold starts. |
| HTTPS Only | On | |

**Monitoring → Health check:** path `/health`.

**API → CORS:** leave the list **empty**. Azure's built-in CORS overrides the app's own and blocks the frontend. The app handles CORS itself through `ALLOWED_ORIGINS_STR`.

### 3.3 App settings (environment variables)

**Settings → Environment variables → App settings**, one entry per variable:

| Name | Value |
|---|---|
| `DATABASE_URL` | Supabase connection string from step 2 |
| `SECRET_KEY` | See the box below |
| `ALLOWED_ORIGINS_STR` | Your Vercel production URL. Fill in after step 4, e.g. `https://your-app.vercel.app,https://your-domain.org` |
| `APP_ENV` | `staging` for Groq, `production` for Gemini (step 5) |
| `GROQ_API_KEY` | if `APP_ENV=staging` |
| `GOOGLE_API_KEY` | if `APP_ENV=production` |
| `AUDIO_UPLOAD_DIR` | `/home/data/audio` (`/home` persists across restarts) |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `true` (Azure installs `requirements.txt` on deploy) |

> ### ⚠️ `SECRET_KEY`: decide before going live
> This key signs logins **and** generates the pseudonymous `participant_code` in research exports.
> - **Keep the current key** (the original developers send it to you through a secure channel): users stay logged in, and the same person keeps the same `participant_code` in old and new exports. **Recommended if you'll analyse data from before the handover.**
> - **Generate a new one** (`openssl rand -hex 32`): everyone has to log in again, and every participant gets a **new** code, so pre-handover and post-handover data can't be linked per person.
>
> Either way, store it somewhere safe. Losing it has the same effect as changing it.

### 3.4 Connect GitHub deployment

1. Web App → **Deployment Center** → Source: **GitHub** → authorize the lab account → pick the lab org, the repo and branch `master`.
2. Azure commits a **new workflow file** to the repo with its own secret. Then:
   - **Delete the old** `.github/workflows/master_C2PCT.yml`.
   - In the new workflow, make sure the build installs `backend/requirements.txt` and uploads `./backend` as the artifact (copy those two steps from the old file). The app root on Azure **must be the contents of `backend/`**, otherwise `startup.sh` isn't found.
3. Push to `master` (or re-run the workflow), then open `https://<your-app>.azurewebsites.net/health`. It should return `{"status":"ok"}`.

If it fails, check **Monitoring → Log stream**. The usual causes are a wrong startup command, a wrong artifact root, or a bad `DATABASE_URL`.

---

## 4. Create the frontend on Vercel

1. Vercel → **Add New → Project** → import the repo from the lab's GitHub org.
2. **Root Directory:** `frontend`. Vercel detects Next.js automatically.
3. **Environment Variables** (Production and Preview):

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_API_URL` | `https://<your-app>.azurewebsites.net` (no trailing slash) |

4. Deploy. Then note the **production** domain under **Settings → Domains**, e.g. `your-app.vercel.app`, and add a custom domain if you have one.
5. Put that domain (and the custom one) into the Azure `ALLOWED_ORIGINS_STR` setting (step 3.3), then **restart** the Azure app.

> Preview deployments get URLs with a random hash (`…-abc123-team.vercel.app`) that **aren't** in `ALLOWED_ORIGINS_STR`, so logging in from them fails with a CORS error. Always test on the production domain.

---

## 5. Choose the AI provider

`APP_ENV` picks the provider. Every AI feature uses the same one.

| `APP_ENV` | Provider | Variables |
|---|---|---|
| `staging` | **Groq**: fast, cheap | `GROQ_API_KEY` (from console.groq.com). Optional `GROQ_MODEL` (default `openai/gpt-oss-120b`). |
| `production` | **Google Gemini** | `GOOGLE_API_KEY` (from aistudio.google.com, with billing). Optional `LLM_MODEL` (default `gemini-2.0-flash`). |

The names "staging" and "production" are historical: either is fine for real use. Create the key **on the lab's own account**. The original developers' keys will be revoked.

Without a working key, the app still runs. Agents show a short fallback message, and the Observer saves no insights.

---

## 6. Database migrations and the first admin

From any machine with Python 3.11+:

```bash
git clone <lab repo URL>
cd <repo>/backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
```

Create `backend/.env` with the production values (at least `DATABASE_URL` and the same `SECRET_KEY` as Azure). Then apply migrations:

```bash
alembic upgrade head
```

`alembic current` should then print the newest revision followed by `(head)`.

Make a lab member an admin. They register in the app first, then:

```bash
python -m scripts.make_admin lab.member@your-lab.org
```

After that, admins manage roles from **Admin → Manage Users**. Teachers can also be promoted with `python -m scripts.make_teacher …`.

> **Every future release that adds a migration** (a new file in `backend/alembic/versions/`) needs `alembic upgrade head` run against production **before** pushing the code. Azure does not run migrations itself.

Delete the local `.env` afterwards, or keep it somewhere secure: it contains production secrets.

---

## 7. Verify

- [ ] `https://<azure-app>/health` returns `ok`.
- [ ] Log in on the **Vercel production domain** (no CORS error in the browser console).
- [ ] Start an individual session. Cards load, and the coach answers in the interface language.
- [ ] Create a workshop and start a group session with two accounts (two browsers):
  - live updates work;
  - drawing cards works;
  - the end page shows the evaluation, answers and synthesis.
- [ ] **Admin → CSV export** downloads and contains the session you just made.
- [ ] Old data is present (old users can log in, if you kept `SECRET_KEY`).

---

## 8. Decommission the old setup

*Original developers, once step 7 passes.*

- Delete the old Azure Web App and the old Vercel project.
- Revoke the old Groq/Gemini keys.
- Leave the Supabase and GitHub organizations, or have the lab remove you.
- Delete any local `.env` files containing production secrets.

---

## Running it day to day

| Task | How |
|---|---|
| Deploy | Push to `master`. Vercel and Azure both deploy automatically. |
| Schema change | Add an Alembic migration, run `alembic upgrade head` on production, **then** push. |
| Logs | Azure → Web App → **Log stream**. Vercel → Project → **Logs**. |
| Backups | Supabase Pro daily backups (+ PITR if enabled). Do a test restore once. |
| Research data | Admin → CSV / Excel export (pseudonymous). Raw data lives in Supabase. |
| Promote users | Admin → Manage Users |

### Scaling beyond one server

Live group sessions keep their state in the server's memory. That's why `startup.sh` runs **one worker** and the app runs on **one instance**. That's enough for typical classroom use. To scale out:

1. Create an **Azure Cache for Redis** and set `REDIS_URL`. The app then shares live session state and messages through Redis.
2. Raise `WEB_CONCURRENCY` (workers) and/or the App Service instance count.

Don't scale out without Redis: members of the same group session would end up on different servers and see different states.

### Data protection

- Exports are pseudonymous, but the database itself holds **emails and profile data**. Treat the Supabase project as personal data under your institution's rules (access control, retention, GDPR).
- `SECRET_KEY` is the key to both logins and pseudonyms. Keep it secret and don't change it casually (see step 3.3).
