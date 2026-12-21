import type { Prisma } from "@prisma/client";
import {
  MATCH_DEMO_ID,
  bucketForRuns,
  type BallHistoryItem,
  type BallMessage,
  type ExtraType,
  type MatchSummary,
} from "@krikbuzz/shared";
import { prisma } from "../lib/prisma.js";
import { notFound } from "../lib/errors.js";
import {
  generateDelivery,
  mulberry32,
  overNumberForBall,
  oversDisplay,
  runRate,
  type DeliveryOutcome,
} from "../simulator/engine.js";
import { env } from "../config/env.js";
import { scoreCompletedOver } from "./predictionService.js";
import { publishBall } from "../websocket/hub.js";
import { enqueueCommentary } from "../ai/commentaryQueue.js";

export interface InningsState {
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  dismissed: string[];
  lineup: string[]; // batting order (player ids)
  bowlerOrder: string[];
  bowlerIndex: number;
  runsByBatter: Record<string, number>;
}

const HISTORY_PAGE_SIZE = 500;

function emptyState(lineup: string[], bowlerOrder: string[]): InningsState {
  return {
    strikerId: lineup[0] ?? null,
    nonStrikerId: lineup[1] ?? null,
    bowlerId: bowlerOrder[0] ?? null,
    dismissed: [],
    lineup,
    bowlerOrder,
    bowlerIndex: 0,
    runsByBatter: {},
  };
}

function asState(raw: unknown, lineup: string[], bowlerOrder: string[]): InningsState {
  const base = emptyState(lineup, bowlerOrder);
  if (raw && typeof raw === "object") {
    return { ...base, ...(raw as Partial<InningsState>) };
  }
  return base;
}

async function getPlayersForTeam(matchId: string, team: string) {
  return prisma.player.findMany({ where: { matchId, team }, orderBy: { name: "asc" } });
}

function nextBatter(state: InningsState): string | null {
  const out = new Set([...state.dismissed, state.strikerId, state.nonStrikerId].filter(Boolean));
  for (const id of state.lineup) {
    if (!out.has(id)) return id;
  }
  return null;
}

function nextBowler(state: InningsState): string | null {
  if (state.bowlerOrder.length === 0) return null;
  state.bowlerIndex += 1;
  return state.bowlerOrder[state.bowlerIndex % state.bowlerOrder.length];
}

/**
 * Ensure an innings row exists for the match's current innings number.
 * Batting team alternates each innings; every second innings of a pair
 * chases the previous innings total + 1.
 */
async function ensureInnings(tx: Prisma.TransactionClient, matchId: string) {
  const match = await tx.match.findUniqueOrThrow({ where: { id: matchId } });
  const n = match.currentInnings;
  const existing = await tx.innings.findUnique({
    where: { matchId_inningsNumber: { matchId, inningsNumber: n } },
  });
  if (existing) return { match, innings: existing };

  const battingTeam = n % 2 === 1 ? match.teamA : match.teamB;
  const bowlingTeam = n % 2 === 1 ? match.teamB : match.teamA;

  let target: number | null = null;
  if (n % 2 === 0) {
    const prev = await tx.innings.findUnique({
      where: { matchId_inningsNumber: { matchId, inningsNumber: n - 1 } },
    });
    if (prev) target = prev.totalRuns + 1;
  }

  const batPlayers = await tx.player.findMany({
    where: { matchId, team: battingTeam, isBatter: true },
    orderBy: { name: "asc" },
  });
  const bowlPlayers = await tx.player.findMany({
    where: { matchId, team: bowlingTeam, isBowler: true },
    orderBy: { name: "asc" },
  });
  const lineup = batPlayers.map((p) => p.id);
  const bowlerOrder = bowlPlayers.map((p) => p.id);
  const state = emptyState(lineup, bowlerOrder);

  const innings = await tx.innings.create({
    data: {
      matchId,
      inningsNumber: n,
      battingTeam,
      target,
      status: "LIVE",
      state: state as unknown as Prisma.InputJsonValue,
    },
  });
  return { match, innings };
}

async function maybeEndInnings(
  tx: Prisma.TransactionClient,
  match: { id: string; currentInnings: number; oversPerInnings: number },
  innings: { id: string; inningsNumber: number; totalRuns: number; wickets: number; legalBalls: number; target: number | null },
  state: InningsState
): Promise<boolean> {
  const oversDone = innings.legalBalls >= match.oversPerInnings * 6;
  const allOut = innings.wickets >= 10 || nextBatter(state) === null;
  const targetChased = innings.target != null && innings.totalRuns >= innings.target;
  if (!oversDone && !allOut && !targetChased) return false;

  await tx.innings.update({
    where: { id: innings.id },
    data: { status: "COMPLETED" },
  });
  // Cycle to the next innings indefinitely so the demo match stays live.
  await tx.match.update({
    where: { id: match.id },
    data: { currentInnings: match.currentInnings + 1, status: "LIVE" },
  });
  return true;
}

export interface RecordedBall {
  seq: number;
  event: Awaited<ReturnType<typeof prisma.ballEvent.findUniqueOrThrow>>;
  inningsRuns: number;
  inningsWickets: number;
  inningsLegalBalls: number;
  createdAt: Date;
}

/**
 * Core delivery pipeline: generate (or accept) an outcome, allocate seq,
 * apply cricket rules, persist atomically, score completed overs.
 * The caller is responsible for broadcasting AFTER this resolves.
 */
export async function recordDelivery(
  matchId: string,
  opts: { outcome?: DeliveryOutcome; rng?: () => number } = {}
): Promise<RecordedBall> {
  const rng = opts.rng ?? (env.deterministicSim ? mulberry32(42) : Math.random);

  const result = await prisma.$transaction(async (tx) => {
    const { match, innings } = await ensureInnings(tx, matchId);
    if (match.status === "COMPLETED") {
      await tx.match.update({ where: { id: matchId }, data: { status: "LIVE" } });
    }

    // Allocate the per-match sequence number transactionally.
    const bumped = await tx.match.update({
      where: { id: matchId },
      data: { nextSeq: { increment: 1 } },
      select: { nextSeq: true },
    });
    const seq = bumped.nextSeq;

    const inningsState = asState(
      innings.state,
      (await tx.player.findMany({ where: { matchId, team: innings.battingTeam, isBatter: true } })).map((p) => p.id),
      (await tx.player.findMany({
        where: { matchId, team: innings.battingTeam === match.teamA ? match.teamB : match.teamA, isBowler: true },
      })).map((p) => p.id)
    );

    const outcome: DeliveryOutcome =
      opts.outcome ?? generateDelivery(env.deterministicSim ? mulberry32(seq * 2654435761) : rng);

    const totalRuns = outcome.runsOffBat + outcome.extras;
    const overInfo = overNumberForBall(innings.legalBalls);
    const newLegalBalls = innings.legalBalls + (outcome.isLegal ? 1 : 0);

    const strikerBefore = inningsState.strikerId;
    const nonStrikerBefore = inningsState.nonStrikerId;

    // Strike rotation: bat runs + bye/leg-bye extras rotate; wide/no-ball/penalty extras do not.
    const strikeRuns =
      outcome.runsOffBat +
      (outcome.extraType === "bye" || outcome.extraType === "leg_bye" ? outcome.extras : 0);
    let swapStrike = strikeRuns % 2 === 1;
    const overCompleted = outcome.isLegal && newLegalBalls % 6 === 0 && newLegalBalls > 0;
    if (overCompleted) swapStrike = true; // new over -> new striker

    // Wicket handling.
    let dismissedId: string | null = null;
    let newBatterId: string | null = null;
    if (outcome.isWicket && outcome.isLegal) {
      dismissedId = inningsState.strikerId;
      if (dismissedId) inningsState.dismissed.push(dismissedId);
      inningsState.strikerId = null;
      newBatterId = nextBatter(inningsState);
    }

    // Update batter runs (bat runs only, legal deliveries).
    if (outcome.isLegal && strikerBefore) {
      inningsState.runsByBatter[strikerBefore] =
        (inningsState.runsByBatter[strikerBefore] ?? 0) + outcome.runsOffBat;
    }

    // Rotate strike.
    if (swapStrike && !outcome.isWicket) {
      const t = inningsState.strikerId;
      inningsState.strikerId = inningsState.nonStrikerId;
      inningsState.nonStrikerId = t;
    } else if (outcome.isWicket) {
      // dismissed striker replaced by new batter at the same end
      inningsState.strikerId = newBatterId;
      // non-striker unchanged
    }

    // Over completed -> new bowler next ball.
    if (overCompleted) {
      const nb = nextBowler(inningsState);
      if (nb) inningsState.bowlerId = nb;
    }

    const newWickets = innings.wickets + (outcome.isWicket ? 1 : 0);
    const newTotal = innings.totalRuns + totalRuns;

    const event = await tx.ballEvent.create({
      data: {
        matchId,
        inningsId: innings.id,
        seq,
        overNumber: overInfo.overNumber,
        deliveryNumber: overInfo.ballInOver,
        strikerId: strikerBefore,
        nonStrikerId: nonStrikerBefore,
        bowlerId: inningsState.bowlerId,
        runsOffBat: outcome.runsOffBat,
        extras: outcome.extras,
        totalRuns,
        extraType: outcome.extraType.toUpperCase() as "NONE" | "WIDE" | "NO_BALL" | "BYE" | "LEG_BYE" | "PENALTY",
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType,
        isLegal: outcome.isLegal,
        commentaryStatus: "PENDING",
      },
    });

    const updatedInnings = await tx.innings.update({
      where: { id: innings.id },
      data: {
        totalRuns: newTotal,
        wickets: Math.min(newWickets, 10),
        legalBalls: newLegalBalls,
        state: inningsState as unknown as Prisma.InputJsonValue,
      },
    });

    await tx.match.update({ where: { id: matchId }, data: { status: "LIVE" } });

    // Score the completed over (or partial final over when innings ends).
    const overJustCompleted = overCompleted;
    const inningsEnded = await maybeEndInnings(
      tx,
      { id: match.id, currentInnings: match.currentInnings, oversPerInnings: match.oversPerInnings },
      updatedInnings,
      inningsState
    );
    const overToScore = overJustCompleted || inningsEnded ? overInfo.overNumber : null;
    if (overToScore != null) {
      await scoreCompletedOver(tx, matchId, innings.inningsNumber, overToScore);
    }

    return {
      seq,
      eventId: event.id,
      inningsRuns: updatedInnings.totalRuns,
      inningsWickets: updatedInnings.wickets,
      inningsLegalBalls: updatedInnings.legalBalls,
      createdAt: event.createdAt,
    };
  });

  const event = await prisma.ballEvent.findUniqueOrThrow({
    where: { id: result.eventId },
    include: { innings: true, striker: true, nonStriker: true, bowler: true },
  });

  const ballMessage: BallMessage = {
    type: "ball",
    seq: result.seq,
    matchId,
    innings: event.innings.inningsNumber,
    over: event.overNumber,
    ball: event.deliveryNumber,
    runsOffBat: event.runsOffBat,
    extras: event.extras,
    totalRuns: event.totalRuns,
    wicket: event.isWicket,
    legal: event.isLegal,
    score: result.inningsRuns,
    wickets: result.inningsWickets,
    legalBalls: result.inningsLegalBalls,
    runRate: runRate(result.inningsRuns, result.inningsLegalBalls),
    extraType: event.extraType.toLowerCase() as ExtraType,
    wicketType: event.wicketType,
    strikerId: event.strikerId,
    nonStrikerId: event.nonStrikerId,
    bowlerId: event.bowlerId,
    createdAt: result.createdAt.toISOString(),
  };

  publishBall(matchId, ballMessage);
  enqueueCommentary(matchId, result.seq, ballMessage);
  return { seq: result.seq, event, inningsRuns: result.inningsRuns, inningsWickets: result.inningsWickets, inningsLegalBalls: result.inningsLegalBalls, createdAt: result.createdAt };
}

/** Fetch committed ball events with seq > since, ascending, paginated. */
export async function getBallHistory(matchId: string, since: number) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw notFound("Match not found");

  const events = await prisma.ballEvent.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: "asc" },
    take: HISTORY_PAGE_SIZE + 1,
    include: { innings: true, striker: true, nonStriker: true, bowler: true },
  });

  const page = events.slice(0, HISTORY_PAGE_SIZE);
  const hasMore = events.length > HISTORY_PAGE_SIZE;

  // Reconstruct per-ball score snapshots by folding totals.
  const balls: BallHistoryItem[] = [];
  // Track cumulative per innings for snapshot reconstruction.
  const cum = new Map<number, { runs: number; wickets: number; legalBalls: number }>();
  // Seed cumulative state by replaying all events <= since per innings.
  const prior = await prisma.ballEvent.findMany({
    where: { matchId, seq: { lte: since } },
    orderBy: { seq: "asc" },
    select: { innings: { select: { inningsNumber: true } }, totalRuns: true, isWicket: true, isLegal: true },
  });
  for (const p of prior) {
    const inn = p.innings.inningsNumber;
    const c = cum.get(inn) ?? { runs: 0, wickets: 0, legalBalls: 0 };
    c.runs += p.totalRuns;
    c.wickets += p.isWicket ? 1 : 0;
    c.legalBalls += p.isLegal ? 1 : 0;
    cum.set(inn, c);
  }

  for (const e of page) {
    const inn = e.innings.inningsNumber;
    const c = cum.get(inn) ?? { runs: 0, wickets: 0, legalBalls: 0 };
    c.runs += e.totalRuns;
    c.wickets += e.isWicket ? 1 : 0;
    c.legalBalls += e.isLegal ? 1 : 0;
    cum.set(inn, c);
    balls.push({
      type: "ball",
      seq: e.seq,
      matchId: e.matchId,
      innings: inn,
      over: e.overNumber,
      ball: e.deliveryNumber,
      runsOffBat: e.runsOffBat,
      extras: e.extras,
      totalRuns: e.totalRuns,
      wicket: e.isWicket,
      legal: e.isLegal,
      score: c.runs,
      wickets: c.wickets,
      legalBalls: c.legalBalls,
      runRate: runRate(c.runs, c.legalBalls),
      extraType: e.extraType.toLowerCase() as ExtraType,
      wicketType: e.wicketType,
      createdAt: e.createdAt.toISOString(),
    });
  }

  return {
    balls,
    nextSince: hasMore ? page[page.length - 1].seq : undefined,
  };
}

export async function listMatches(): Promise<MatchSummary[]> {
  const matches = await prisma.match.findMany({ orderBy: { createdAt: "asc" } });
  const summaries: MatchSummary[] = [];
  for (const m of matches) {
    const inn = await prisma.innings.findFirst({
      where: { matchId: m.id, status: "LIVE" },
      orderBy: { inningsNumber: "desc" },
    });
    const overs = inn ? oversDisplay(inn.legalBalls).label : "0.0";
    summaries.push({
      id: m.id,
      title: m.title,
      status: m.status.toLowerCase() as MatchSummary["status"],
      teamA: m.teamA,
      teamB: m.teamB,
      currentInnings: m.currentInnings,
      score: inn?.totalRuns ?? 0,
      wickets: inn?.wickets ?? 0,
      legalBalls: inn?.legalBalls ?? 0,
      overs,
      runRate: inn ? runRate(inn.totalRuns, inn.legalBalls) : null,
    });
  }
  return summaries;
}

export async function getMatchDetail(matchId: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      players: true,
      innings: { orderBy: { inningsNumber: "asc" } },
    },
  });
  if (!match) throw notFound("Match not found");
  return match;
}
