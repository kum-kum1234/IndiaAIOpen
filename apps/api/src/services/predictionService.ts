import type { Prisma } from "@prisma/client";
import {
  PREDICTION_BUCKETS,
  bucketForRuns,
  pointsForPrediction,
  type LeaderboardEntry,
  type PredictionBucket,
} from "@krikbuzz/shared";
import { prisma } from "../lib/prisma.js";
import { conflict, notFound, unprocessable } from "../lib/errors.js";

function toDbBucket(b: PredictionBucket): string {
  return b;
}
function fromDbBucket(s: string): PredictionBucket {
  if ((PREDICTION_BUCKETS as string[]).includes(s)) return s as PredictionBucket;
  throw new Error(`Unknown bucket ${s}`);
}

/**
 * Score all pending predictions for a completed over. Idempotent via the
 * OverResult unique key — a second call for the same over is a no-op.
 * Partial overs (innings ended early) are scored on their actual runs.
 */
export async function scoreCompletedOver(
  tx: Prisma.TransactionClient,
  matchId: string,
  inningsNumber: number,
  overNumber: number
): Promise<void> {
  const agg = await tx.ballEvent.aggregate({
    where: { matchId, innings: { inningsNumber }, overNumber },
    _sum: { totalRuns: true },
  });
  const totalRuns = agg._sum.totalRuns ?? 0;
  const actualBucket = bucketForRuns(totalRuns);

  try {
    await tx.overResult.create({
      data: { matchId, inningsNumber, overNumber, totalRuns, actualBucket },
    });
  } catch (e) {
    // Unique constraint -> already scored. Ignore.
    if ((e as { code?: string }).code === "P2002") return;
    throw e;
  }

  const pending = await tx.prediction.findMany({
    where: {
      matchId,
      inningsNumber,
      overNumber,
      resultStatus: "PENDING",
    },
  });
  for (const p of pending) {
    const points = pointsForPrediction(fromDbBucket(p.bucket), actualBucket);
    await tx.prediction.update({
      where: { id: p.id },
      data: { pointsAwarded: points, resultStatus: "SCORED" },
    });
  }
}

/**
 * Submit a prediction. Enforced server-side:
 * - bucket must be valid
 * - one prediction per user/match/innings/over (unique constraint)
 * - over must not have started (no ball event for that over yet)
 * - over must be the current upcoming over
 */
export async function submitPrediction(input: {
  matchId: string;
  userId: string;
  inningsNumber: number;
  overNumber: number;
  bucket: PredictionBucket;
}) {
  const match = await prisma.match.findUnique({ where: { id: input.matchId } });
  if (!match) throw notFound("Match not found");
  if (input.inningsNumber !== match.currentInnings) {
    throw unprocessable("Predictions can only be made for the current innings", "invalid_innings");
  }

  const innings = await prisma.innings.findUnique({
    where: {
      matchId_inningsNumber: { matchId: input.matchId, inningsNumber: input.inningsNumber },
    },
  });
  const legalBalls = innings?.legalBalls ?? 0;
  // The prediction window targets the next over that has NOT yet begun:
  // if the current over is part-way through, that is the following over.
  const nextOver =
    legalBalls % 6 === 0 ? legalBalls / 6 + 1 : Math.floor(legalBalls / 6) + 2;
  const currentOver = nextOver;

  // Determine whether the requested over has already started.
  const firstBall = await prisma.ballEvent.findFirst({
    where: { matchId: input.matchId, innings: { inningsNumber: input.inningsNumber }, overNumber: input.overNumber },
    select: { id: true },
  });
  if (firstBall) {
    throw conflict("Predictions are locked — this over has already started", "prediction_locked");
  }
  if (input.overNumber !== currentOver) {
    throw unprocessable(
      `Predictions are only accepted for the upcoming over (${currentOver})`,
      "invalid_over"
    );
  }

  try {
    const pred = await prisma.prediction.create({
      data: {
        matchId: input.matchId,
        inningsNumber: input.inningsNumber,
        overNumber: input.overNumber,
        userId: input.userId,
        bucket: toDbBucket(input.bucket),
      },
    });
    return pred;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      throw conflict("You have already predicted for this over", "duplicate_prediction");
    }
    throw e;
  }
}

export async function getMyPredictions(userId: string, matchId: string) {
  return prisma.prediction.findMany({
    where: { userId, matchId },
    orderBy: [{ inningsNumber: "asc" }, { overNumber: "asc" }],
  });
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw notFound("Match not found");

  const grouped = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { matchId, resultStatus: "SCORED" },
    _sum: { pointsAwarded: true },
    _count: { _all: true },
  });

  const exactCounts = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { matchId, resultStatus: "SCORED", pointsAwarded: 10 },
    _count: { _all: true },
  });
  const exactMap = new Map(exactCounts.map((e) => [e.userId, e._count._all]));

  const users = await prisma.user.findMany({
    where: { id: { in: grouped.map((g) => g.userId) } },
    select: { id: true, name: true },
  });
  const nameMap = new Map(users.map((u) => [u.id, u.name]));

  const entries: LeaderboardEntry[] = grouped
    .map((g) => ({
      rank: 0,
      userId: g.userId,
      name: nameMap.get(g.userId) ?? "Fan",
      points: g._sum.pointsAwarded ?? 0,
      predictionsCount: g._count._all,
      exactMatches: exactMap.get(g.userId) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.exactMatches - a.exactMatches ||
        b.predictionsCount - a.predictionsCount ||
        a.userId.localeCompare(b.userId)
    )
    .map((e, i) => ({ ...e, rank: i + 1 }));

  return entries;
}
