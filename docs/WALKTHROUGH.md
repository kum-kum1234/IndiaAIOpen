# Walkthrough

## Demo script

1. `npm run dev:api` + `npm run dev:web` → open http://localhost:5173.
2. Home shows the live `demo` match (Falcons vs Hawks) — score updates from
   real server events, never a timer.
3. Open match centre → ball-by-ball feed + AI commentary lines arrive after
   each ball; connection pill shows Live / Reconnecting.
4. Sign up a fan → Predictions tab → pick a bucket for the next un-started
   over → submit; duplicate submit returns 409. When the over completes,
   points appear on the Leaderboard tab.
5. Fan Zone → send chat; try an abusive message → 422 moderation rejection.
6. Ask the Match → "What is the score?" (answered from DB) vs "How many
   centuries has player X scored in Tests?" → refusal (no such data).
7. Reload the page → score/feed recover via `since=lastSeq` replay.
8. Admin login (`ADMIN_EMAIL`/`ADMIN_PASSWORD`) → /admin → "Trigger tick".

## Evaluator questions

**Q: How does a reconnecting fan get missed balls?**
Every committed delivery is persisted with a per-match strictly increasing
`seq` allocated inside the ball transaction. The client stores `lastSeq`
(localStorage) and reconnects with `?since=lastSeq`. The server subscribes
and buffers live events, replays `seq > since` from Postgres in order,
flushes the buffer de-duplicated, then goes live. Postgres is the durable
replay source; WS is only the delivery channel.

**Q: How do you stop AI inventing stats?**
Retrieval-first Q&A: the backend classifies the question and runs reviewed,
parameterized Prisma queries. The LLM receives only the retrieved evidence
object and is instructed to use only those facts; unsupported intents are
marked `answerable:false` and refused before/without fabrication. No
model-generated SQL anywhere.

**Q: What breaks first at 100k fans?**
A single WS instance: concurrent sockets, outbound bandwidth, fan-out CPU and
per-socket buffers. Scaling path: horizontal replicas + Redis Pub/Sub for
event distribution, Postgres for durable replay, cached match state,
isolated simulator/AI workers, and capacity planning from measured load
tests — we do not claim 100k without measurement.

**Q: What if the AI provider goes down?**
Ball persistence, scoring and broadcast never wait on AI. Commentary falls
back to a deterministic factual line; Q&A returns a graceful "temporarily
unavailable"; moderation falls back to a conservative local filter.
The match feed is unaffected.

**Q: How are duplicate predictions prevented?**
Server-side: the over's first persisted delivery locks the window, the
"next un-started over" is computed from DB state, and a unique constraint on
(matchId, inningsNumber, overNumber, userId) plus a transaction closes
races. Over scoring is idempotent via the OverResult unique key.

## Known limitations

- Single-instance MVP: in-memory chat rate limit and WS fan-out; Redis hooks
  documented for multi-instance.
- Simulation simplifies some cricket edge cases (no run-outs on wides,
  bowled/caught/etc. chosen randomly).
- Match cycles innings numbers indefinitely rather than starting a "new
  match" entity.
