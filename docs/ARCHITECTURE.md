# Architecture

## Components

```
React SPA (Vite)
   │  REST /api/*  +  ws://host/ws?matchId&since
   ▼
Express API (apps/api)
   ├── routes/controllers (thin) → services → Prisma
   ├── WebSocket server (native ws) at exactly /ws
   ├── Simulator worker (single lease owner per match)
   └── AI layer (provider abstraction; mock | gemini)
        │
        ▼
PostgreSQL (Prisma) — durable event log + replay source
```

## Authoritative event flow

1. Simulator generates a `DeliveryOutcome` (weighted random, seeded RNG in tests).
2. `MatchService.recordDelivery` runs one DB transaction:
   - `UPDATE matches SET nextSeq = nextSeq + 1 RETURNING` — per-match seq.
   - Insert `BallEvent` (`@@unique(matchId, seq)`).
   - Update `Innings` totals (runs, wickets, legalBalls) and JSON state
     (striker/non-striker/bowler, dismissed, batter runs).
   - If the over completed (or innings ended on a partial over), create
     `OverResult` and score pending `Prediction`s — all in the same tx.
3. After commit, the ball message is published to WS subscribers, then an
   AI commentary job is queued asynchronously.

Events are **never** broadcast before commit; a rolled-back transaction
produces no seq and no broadcast.

## Cricket rules implemented

- Legal ball → `legalBalls++`; wide/no-ball are illegal and do not.
- Wide: ≥1 wide extra; no-ball: 1 extra + bat runs allowed.
- Bye/leg-bye/penalty runs are extras (team total, not batter runs).
- Over ends after **6 legal balls**; strike rotates on odd runs
  (bat runs + bye/leg-bye extras) and at every over change; new bowler each over.
- Innings ends at overs limit, 10 wickets, or target (2nd of each pair).
- Match cycles innings indefinitely (innings numbers keep incrementing)
  so `demo` is always live.
- Overs display is legal-ball based (`10.2`, never `10.33`); run rate is
  null until a legal ball exists.

## WebSocket replay-before-live

Per connection (`/ws?matchId=X&since=N`):

1. Validate matchId and `since` (non-negative safe integer).
2. Subscribe the socket with a **buffering** handler.
3. Page through `BallEvent` rows `seq > since` ascending (500/page).
4. Send replayed balls, tracking highest seq sent.
5. Flush buffered live events with `seq > lastSent`, de-duplicated.
6. Flip handler to live send.

PostgreSQL is the durable replay source; the socket layer is delivery only.
Clients additionally persist `lastSeq` per match, ignore `seq <= lastSeq`,
refuse to advance over gaps, and reconnect with exponential backoff + jitter.

Transport is at-least-once; client-side de-dup gives exactly-once UI state.

## Scaling

Single-instance MVP. `SimulatorLease` row guarantees one producer per match.
For multi-instance: Redis Pub/Sub for cross-instance fan-out (Postgres stays
the replay source), Redis-backed chat rate limiting, sticky sessions not
required for correctness (replay is per-connection from DB). See
OPERATIONS.md.

## AI safety

- Provider interface: `generateCommentary`, `answerMatchQuestion`,
  `moderateMessage`. Mock provider is default; Gemini behind env config.
- Commentary is generated **after** broadcast from committed facts only;
  failures produce a deterministic fallback line.
- Q&A is retrieval-first: deterministic intent handlers query Postgres;
  unknown intents go to the LLM with an evidence object marked
  `answerable:false` when unsupported — the model cannot invent stats.
- Chat moderation runs before save/broadcast; provider failure falls back to
  a conservative local filter (documented policy).
