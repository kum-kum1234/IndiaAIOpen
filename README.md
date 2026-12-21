# Krikbuzz Live

A mobile-first real-time cricket match centre: live scoreboard, ball-by-ball
feed, AI commentary, over predictions, leaderboard, moderated fan chat and a
match-aware AI assistant — all backed by a real PostgreSQL event log and native
WebSockets.

## Stack

- **Web**: React 18 + Vite + TypeScript (`apps/web`)
- **API**: Node.js + Express + TypeScript, native `ws` WebSockets (`apps/api`)
- **DB**: PostgreSQL + Prisma
- **Shared contract**: `packages/shared` (types, constants)
- **AI**: provider abstraction with deterministic mock + Gemini implementation

## Quick start

Prereqs: Node.js 20+, PostgreSQL (local or Docker).

```bash
# 1. Install
npm install

# 2. Database (docker compose up -d postgres) OR point DATABASE_URL at your DB
#    .env already defaults to postgresql://postgres@localhost:5433/krikbuzz

# 3. Env
cp .env.example apps/api/.env   # fill JWT_SECRET, ADMIN_PASSWORD

# 4. Migrate + seed (idempotent: demo match + admin)
npm run db:migrate -w apps/api
npm run db:seed -w apps/api

# 5. Run
npm run dev:api     # http://localhost:4000  (REST + ws://localhost:4000/ws)
npm run dev:web     # http://localhost:5173  (proxies /api and /ws)
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev:api` / `dev:web` | Dev servers |
| `npm test` | Unit + contract/integration tests (contract tests need the API running) |
| `npm run typecheck` | TypeScript check all packages |
| `npm run build` | Build shared → api → web |
| `node apps/api/tests/load/ws-load.mjs` | 50-client WebSocket load test |

## Key endpoints

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup|login` → `{ token, user }`
- `GET /api/matches`, `GET /api/matches/:id/balls?since=N`
- `ws://host/ws?matchId=demo&since=N` — replay-then-live delivery
- `POST /api/matches/:id/predictions|chat|ask|simulate` (auth as required)
- `GET /api/matches/:id/leaderboard`

See `docs/API.md` for the full contract.

## Demo credentials

Admin is seeded from `ADMIN_EMAIL`/`ADMIN_PASSWORD` in `apps/api/.env`
(default `admin@example.com` / `change-this-before-seeding`). Fans sign up via
the UI — public signup always creates a `fan`.

## Documentation

- `docs/ARCHITECTURE.md` — components, event flow, replay algorithm
- `docs/API.md` — exact HTTP + WebSocket contracts
- `docs/DATA_MODEL.md` — Prisma schema notes
- `docs/OPERATIONS.md` — deployment, simulator, Redis, troubleshooting
- `docs/WALKTHROUGH.md` — evaluator Q&A and demo script
