# Operations

## Local development

See README quick start. PostgreSQL can run via `docker compose up -d postgres`
or any local instance — set `DATABASE_URL` in `apps/api/.env`.

Seed is idempotent: `npm run db:seed -w apps/api` creates the `demo` match
(10 overs/innings by default, `DEMO_OVERS_PER_INNINGS`) and the admin user
from `ADMIN_EMAIL`/`ADMIN_PASSWORD`. Re-running is safe.

## Simulator

- One `setInterval` per process (`SIMULATOR_INTERVAL_MS`, default 3000, min 500).
- Single-producer guarantee: `SimulatorLease` row per match, renewed each tick,
  15 s expiry — a second instance cannot double-produce.
- State is fully recovered from Postgres after restart: innings rows, ball
  events, `nextSeq`, and innings JSON state (batters/bowler/dismissed) all
  persist. Nothing resets on restart.
- `DETERMINISTIC_SIM=true` uses a seeded RNG for reproducible outcomes.
- `SIMULATOR_ENABLED=false` disables the loop; admin `POST /simulate` still
  performs one tick (for testing).

## AI

- `AI_PROVIDER=mock` (default) — deterministic, no network.
- `AI_PROVIDER=gemini` + `GEMINI_API_KEY` — real provider, 8 s timeout,
  temperature 0.4, facts-only prompts.
- Commentary never blocks ball broadcast; failures use a deterministic
  fallback line. Q&A failures return a graceful unavailable message.
- Moderation: provider first; on provider error a conservative local
  blocklist decides (fail-safe toward rejecting abuse, documented policy).

## Redis / multi-instance (optional, not required for MVP)

Redis is **not** used in the single-instance MVP:

- Fan-out is in-process (`websocket/hub.ts`). For multiple API replicas,
  publish committed events to Redis Pub/Sub and have each replica fan out to
  its local sockets. Postgres remains the replay source of truth — Redis is
  never the durability layer.
- Chat rate limiting is in-memory per process; replace with Redis sliding
  window when running >1 replica.
- The simulator lease already prevents duplicate producers across instances,
  but only one replica should run `SIMULATOR_ENABLED=true` for a match.

If Redis is configured but unreachable, the app continues in degraded
single-instance mode — correctness is preserved because replay always comes
from Postgres.

## Rate limits (in-memory, per process)

- `/api/auth/signup` 10/min/IP, `/api/auth/login` 20/min/IP
- `/api/matches/:id/chat` extra limiter 30/10s/user + service-level
  5 msgs/10s/user
- `/api/matches/:id/ask` 30/min/user-or-IP

## Deployment

The repo is an npm-workspaces monorepo — deploy from the **repo root** so
`@krikbuzz/shared` resolves. Do not deploy `apps/api` as a standalone folder.

### Required environment variables (API service)

```
DATABASE_URL=postgresql://user:pass@host:5432/dbname   # REQUIRED
JWT_SECRET=<long random>                              # REQUIRED
PORT=4000                                             # host usually injects PORT
WEB_ORIGIN=https://your-frontend-domain
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=<strong>
AI_PROVIDER=mock                                      # or gemini + GEMINI_API_KEY
SIMULATOR_ENABLED=true
SIMULATOR_INTERVAL_MS=3000
```

### Render / Railway / similar (Node web service)

- **Root directory**: repo root (leave blank).
- **Build command**: `npm install && npm run db:deploy -w apps/api`
  (`prisma migrate deploy` applies migrations; `prisma` + `tsx` are runtime
  deps so production installs include them).
- **Start command**: `npm run start -w apps/api`
  (tsx runs `src/index.ts`; `server.listen` binds all interfaces — no
  `localhost` binding issue).
- Seed runs automatically on boot (idempotent).
- WebSockets need a **persistent** service — works on Render/Railway web
  services; does NOT work on serverless/edge functions.

### Frontend on Vercel + API on Render/Railway (recommended split)

Vercel **cannot** host the API — it is serverless and has no persistent
WebSocket/process support. Deploy like this:

1. **API → Render/Railway/Fly** (see settings above). Note the public URL,
   e.g. `https://krikbuzz-api.onrender.com`.
2. **Web → Vercel**:
   - Root directory: `apps/web` (or repo root with framework Vite).
   - Build: `npm install && npm run build` (from `apps/web`, or root
     `npm run build -w apps/web`).
   - Env var: `VITE_API_URL=https://krikbuzz-api.onrender.com`
     (frontend calls it directly; `vercel.json` handles SPA routing).
3. On the **API service**, set `WEB_ORIGIN=https://your-app.vercel.app`
   (CORS + WebSocket origin allowlist, comma-separated for multiple).

### Manual checklist if "page unavailable"

1. Check deploy logs for `startup_failed` — almost always `DATABASE_URL`
   missing/unreachable or migrations not applied.
2. Confirm `DATABASE_URL` uses the **external** connection string of your
   managed Postgres (Render Postgres gives `EXTERNAL_CONNECTION_STRING` —
   internal URLs only work inside the same private network).
3. Confirm the service listens on the port the platform expects
   (`PORT` env is honoured).
4. Confirm you're not on a serverless platform that kills long-lived
   processes/WebSockets.

- API: any persistent Node host. `prisma migrate deploy` + auto-seed run on
  boot. `tsx` and `prisma` are production dependencies for this reason.
- Web: static build (`npm run build -w apps/web`) → Vercel/Netlify/nginx.
  Set `WEB_ORIGIN` to the deployed origin (CORS allowlist, comma-separated).
- Use WSS in production; the same `/ws` path works behind proxies that
  support WebSocket upgrade.
- Health: `GET /api/health`.

## Load test results (measured, this machine)

`node apps/api/tests/load/ws-load.mjs ws://localhost:4000/ws 50 25`:

- 50 concurrent WS clients, full history replay + live: **0 gaps** — every
  client received every committed seq in order.
- Steady-state live delivery latency (commit → client receive):
  **p50 ≈ 17 ms, p95 tail dominated by initial replay drain** (events
  committed while a client replays ~1.5k events wait for replay to finish —
  bounded and self-healing).
- This does NOT claim 100k-connection capacity; it verifies the 50-client
  contract on a dev laptop + local Postgres.

## Troubleshooting

- **No balls appearing**: check `SIMULATOR_ENABLED`, API logs for
  `simulator_tick_failed`, and that only one API instance runs the loop.
- **Client stuck replaying**: history is paginated (500/page); very long
  matches take a few seconds to catch up — this is expected.
- **429 on chat**: 5 msgs/10s/user is enforced server-side; wait for
  `Retry-After`.
- **JWT errors after restart**: `JWT_SECRET` must be stable across restarts.
