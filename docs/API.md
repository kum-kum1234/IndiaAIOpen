# API Contract

Base URL: `http://localhost:4000` (prod: your domain). All JSON.
Errors: `{ "error": { "code": string, "message": string } }`.

## Health

`GET /api/health` → `{ "status": "ok" }` — no auth.

## Auth

`POST /api/auth/signup` `{ email, password (≥8), name }`
→ `201 { token, user: { id, email, name, role: "fan" } }`. Duplicate email → 409.
Role is always `fan`; a `role` field in the body is ignored.

`POST /api/auth/login` `{ email, password }` → `{ token, user }`; bad creds → 401.

Protected endpoints use `Authorization: Bearer <jwt>` (HS256, iss/aud `krikbuzz`).

## Matches

`GET /api/matches` → `{ matches: [MatchSummary] }`
`MatchSummary = { id, title, status, teamA, teamB, currentInnings, score, wickets, legalBalls, overs, runRate }`

`GET /api/matches/:id` → match detail incl. innings rows and players.

`GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...], nextSince? }`
- Every ball with `seq > since`, ascending. `since` defaults to 0.
- Page size 500; when more remain, `nextSince` = last seq of the page —
  re-request with `since=nextSince` to continue (no events skipped).
- Ball item: `{ type:"ball", seq, matchId, innings, over, ball, runsOffBat,
  extras, totalRuns, wicket, legal, score, wickets, legalBalls, runRate,
  extraType, wicketType, createdAt }`.
  `score/wickets/legalBalls/runRate` are the innings snapshot **after** that ball.

## WebSocket — `ws://host/ws?matchId=<id>&since=<seq>`

- `matchId` required and must exist; `since` non-negative integer (default behavior: invalid → error message + close 1008).
- Replays all committed balls `seq > since` ascending, then continues live.
- Ball message: `{ type:"ball", seq, matchId, innings, over, ball,
  runsOffBat, extras, totalRuns, wicket, legal, score, wickets, legalBalls,
  runRate, extraType?, wicketType?, createdAt }` — `seq` strictly increasing.
- Other types: `commentary {seq,text}`, `chat {message}`, `match_status`,
  `heartbeat`, `error {code,message}`.
- Protocol ping every 30s; slow consumers (>1 MiB buffered) closed with 1013
  — clients must reconnect with `since=lastSeq`.

## Predictions

`POST /api/matches/:id/predictions` (auth) `{ innings, over, bucket }`
- `bucket` ∈ `"0-5" | "6-10" | "11+"`.
- Window: the **next over that has not yet begun** (if over N is in progress,
  the window is for over N+1). First persisted delivery of an over locks it.
- `innings` must equal `match.currentInnings`.
- → `201 { id, innings, over, bucket, status }`.
- Errors: 409 `duplicate_prediction` / `prediction_locked`, 422 `invalid_over`/`invalid_innings`, 400 `validation_error`.

`GET /api/matches/:id/predictions/mine` (auth) → own predictions.
`GET /api/matches/:id/leaderboard` → `{ leaderboard: [{rank,userId,name,points,predictionsCount,exactMatches}] }`
ordered by points desc → exactMatches desc → predictionsCount desc → userId.

Scoring at over completion (incl. partial final over): runs 0–5→`0-5`,
6–10→`6-10`, ≥11→`11+`; exact=10, adjacent=3, else 0. Scored once via
`OverResult` unique key.

## Chat

`POST /api/matches/:id/chat` (auth) `{ text }` (1–500 chars, trimmed)
→ `201 { message: { id, userId, name, text, createdAt } }`, broadcast to WS.
- Rate limit: 5 msgs / 10 s / user → 429 `chat_rate_limited` (+Retry-After).
- Moderation before save: rejected → 422 `moderation_rejected`.

`GET /api/matches/:id/chat` → `{ messages: [...] }` (approved only, newest first).

## Ask the Match

`POST /api/matches/:id/ask` `{ question }` (≤500 chars) → `{ answer }`.
Deterministic intents (score, wickets, overs, run rate, target/runs required,
top scorer, last ball, batters, bowler, innings) are answered from Postgres;
anything else is refused with "I don't have enough match data to answer that"
or a provider-grounded answer. Provider outage → graceful unavailable message.

## Admin

`POST /api/matches/:id/simulate` (admin JWT only) — triggers **one** immediate
simulation tick through the same persisted pipeline; never starts a second
loop. Returns `{ ok, simulator, innings }`.

`GET /api/me` (auth) → `{ user, predictions }`.
