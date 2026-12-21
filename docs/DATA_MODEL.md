# Data Model

PostgreSQL via Prisma (`apps/api/prisma/schema.prisma`). Migrations in
`prisma/migrations` — deploy with `prisma migrate deploy`.

## Tables

- **User** — id uuid, email unique (lowercased), name, passwordHash (bcrypt),
  role `FAN|ADMIN`, disabledAt?. Public signup always `FAN`.
- **Match** — id string (`demo` for the demo), title, series, teamA, teamB,
  status `UPCOMING|LIVE|COMPLETED`, currentInnings, nextSeq (transactional
  per-match sequence counter), oversPerInnings.
- **Player** — matchId, team, name, isBatter/isBowler. Demo rosters are
  fictional.
- **Innings** — unique (matchId, inningsNumber); battingTeam, totalRuns,
  wickets, legalBalls, status, target (nullable), `state` JSON holding
  striker/non-striker/bowler ids, dismissed list, batting order, bowler
  order/index and runsByBatter.
- **BallEvent** — unique (matchId, seq); inningsId, overNumber,
  deliveryNumber (legal-ball index within the over), player FKs, runsOffBat,
  extras, totalRuns, extraType, isWicket, wicketType, isLegal,
  commentaryStatus. Indexes on (matchId, seq) and (inningsId, overNumber).
- **Prediction** — unique (matchId, inningsNumber, overNumber, userId);
  bucket string (`0-5|6-10|11+`), pointsAwarded, resultStatus PENDING|SCORED.
- **OverResult** — unique (matchId, inningsNumber, overNumber); totalRuns,
  actualBucket, completedAt. Idempotency key for scoring.
- **ChatMessage** — matchId, userId, text, moderationStatus; index
  (matchId, createdAt).
- **AiCommentary** — unique (matchId, ballSeq); text, provider, status.
- **AiInteraction** — Q&A audit log (question, answer, intent, status).
- **SimulatorLease** — matchId PK, ownerId, leaseExpiresAt; single-producer
  lock for the simulator.

## Conventions

- `seq` starts at 1 per match, strictly increasing, allocated inside the ball
  transaction (`nextSeq` increment) — gaps impossible from rollbacks.
- `overNumber`/`deliveryNumber` are 1-based; `deliveryNumber` counts legal
  balls in the over, so a wide does not advance it.
- `totalRuns = runsOffBat + extras` (extras include wides, no-balls, byes,
  leg-byes, penalties). Extras count to team total, not batter runs.
