# C2PCT Smart Cards — Frontend

Next.js 16 (App Router) app for the C2PCT platform. Project overview, architecture, configuration and deployment are in the [root README](../README.md); handover steps are in [MIGRATION_GUIDE.md](../MIGRATION_GUIDE.md).

## Run locally

```bash
cp .env.example .env      # set NEXT_PUBLIC_API_URL to your backend
npm ci
npm run dev               # http://localhost:3000
```

Checks:

```bash
npx tsc --noEmit
```
```bash
npm run lint
```

## Where things are

| Path | What |
|---|---|
| `src/app/[locale]/` | Pages. Every route is prefixed with the locale (`/en`, `/fr`, `/es`, `/ar`). |
| `src/app/[locale]/cards` | Individual session |
| `src/app/[locale]/group` | Live group session (WebSocket); end page is `src/components/GroupResults.tsx` |
| `src/app/[locale]/admin` | Stats + research export (teachers see their own workshops only), plus `users/`, `cards/`, `workshops/` for admins |
| `src/lib/api.ts` | Every backend call (sends the auth token and UI language) |
| `src/store/` | Zustand: `useAuthStore`, `useSessionStore` (solo) / `useGroupSessionStore` (group), `useGroupStore` (WebSocket + server state) |
| `messages/*.json` | Translations. Add every new key to **all four** files. |

## Notes

- Never call `fetch` from components for backend calls; add a function to `src/lib/api.ts`.
- Group-session phase/card/votes come from the server (`state`/`snapshot` WebSocket messages); the client never decides them.
- This Next.js version differs from older docs. See `AGENTS.md` and `node_modules/next/dist/docs/` before relying on remembered APIs.
- `src/utils/supabase/*` is unused: the app authenticates against the backend, not Supabase Auth.
