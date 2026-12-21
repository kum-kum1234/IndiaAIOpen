import { MAX_QUESTION_LENGTH } from "@krikbuzz/shared";
import { oversDisplay, runRate } from "../simulator/engine.js";
import { prisma } from "../lib/prisma.js";
import { badRequest, notFound } from "../lib/errors.js";
import { getAiProvider } from "../ai/index.js";
import type { InningsState } from "./matchService.js";

interface Evidence {
  intent: string;
  answerable: boolean;
  facts: Record<string, unknown>;
  answer?: string;
}

function classify(q: string): string {
  const s = q.toLowerCase();
  if (/top scorer|highest scorer|most runs/.test(s)) return "top_scorer";
  if (/score|runs|total/.test(s) && /many|what|current|score/.test(s)) return "score";
  if (/wicket/.test(s)) return "wickets";
  if (/over|ball/.test(s) && /many|what|current|played/.test(s)) return "overs";
  if (/run ?rate|rr\b/.test(s)) return "run_rate";
  if (/target|chase|needed|require/.test(s)) return "target";
  if (/last (ball|delivery)|previous ball/.test(s)) return "last_ball";
  if (/batting|batter|striker|non.?striker|on strike/.test(s)) return "batters";
  if (/bowling|bowler/.test(s)) return "bowler";
  if (/innings|batting first|who is batting/.test(s)) return "innings_info";
  return "unknown";
}

async function buildEvidence(matchId: string, question: string): Promise<Evidence> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw notFound("Match not found");
  const intent = classify(question);
  const innings = await prisma.innings.findUnique({
    where: { matchId_inningsNumber: { matchId, inningsNumber: match.currentInnings } },
    include: { ballEvents: { orderBy: { seq: "desc" }, take: 1 } },
  });

  const base = {
    intent,
    matchId,
    matchTitle: match.title,
    teams: { teamA: match.teamA, teamB: match.teamB },
    status: match.status,
    currentInnings: match.currentInnings,
  };

  if (!innings) {
    return {
      intent,
      answerable: intent === "innings_info",
      facts: { ...base, note: "No deliveries bowled yet" },
      answer: intent === "innings_info" ? `${match.teamA} bat first in this demo match.` : undefined,
    };
  }

  const state = (innings.state ?? {}) as Partial<InningsState>;
  const playerIds = [state.strikerId, state.nonStrikerId, state.bowlerId].filter(Boolean) as string[];
  const players = await prisma.player.findMany({
    where: { id: { in: playerIds } },
    select: { id: true, name: true },
  });
  const nameOf = (id?: string | null) => players.find((p) => p.id === id)?.name ?? "unknown";

  const overs = oversDisplay(innings.legalBalls);
  const rr = runRate(innings.totalRuns, innings.legalBalls);
  const lastBall = innings.ballEvents[0];

  const facts: Record<string, unknown> = {
    ...base,
    battingTeam: innings.battingTeam,
    totalRuns: innings.totalRuns,
    wickets: innings.wickets,
    legalBalls: innings.legalBalls,
    overs: overs.label,
    runRate: rr,
    target: innings.target,
    runsRequired: innings.target != null ? Math.max(0, innings.target - innings.totalRuns) : null,
    striker: nameOf(state.strikerId),
    nonStriker: nameOf(state.nonStrikerId),
    bowler: nameOf(state.bowlerId),
    lastBall: lastBall
      ? {
          over: lastBall.overNumber,
          ball: lastBall.deliveryNumber,
          runsOffBat: lastBall.runsOffBat,
          extras: lastBall.extras,
          totalRuns: lastBall.totalRuns,
          wicket: lastBall.isWicket,
          legal: lastBall.isLegal,
        }
      : null,
  };

  switch (intent) {
    case "score":
      return {
        intent,
        answerable: true,
        facts,
        answer: `${innings.battingTeam} are on ${innings.totalRuns}/${innings.wickets} after ${overs.label} overs (run rate ${rr ?? "—"}).`,
      };
    case "wickets":
      return {
        intent,
        answerable: true,
        facts,
        answer: `${innings.wickets} wicket${innings.wickets === 1 ? "" : "s"} fallen in this innings.`,
      };
    case "overs":
      return {
        intent,
        answerable: true,
        facts,
        answer: `${overs.label} overs bowled (${innings.legalBalls} legal balls) in innings ${match.currentInnings}.`,
      };
    case "run_rate":
      return {
        intent,
        answerable: innings.legalBalls > 0,
        facts,
        answer:
          innings.legalBalls > 0
            ? `The current run rate is ${rr}.`
            : "No legal balls bowled yet, so there is no run rate.",
      };
    case "target":
      return {
        intent,
        answerable: innings.target != null,
        facts,
        answer:
          innings.target != null
            ? `Target is ${innings.target}. ${innings.battingTeam} need ${Math.max(0, innings.target - innings.totalRuns)} more runs from ${innings.legalBalls} balls bowled.`
            : "This innings has no target (first innings of the pair).",
      };
    case "last_ball":
      return {
        intent,
        answerable: !!lastBall,
        facts,
        answer: lastBall
          ? `Last delivery: over ${lastBall.overNumber}.${lastBall.deliveryNumber} — ${lastBall.totalRuns} run${lastBall.totalRuns === 1 ? "" : "s"}${lastBall.isWicket ? " and a wicket" : ""}${lastBall.isLegal ? "" : " (extra)"}.`
          : "No deliveries bowled yet.",
      };
    case "batters":
      return {
        intent,
        answerable: true,
        facts,
        answer: `On strike: ${nameOf(state.strikerId)}. Non-striker: ${nameOf(state.nonStrikerId)}. Batting: ${innings.battingTeam}.`,
      };
    case "bowler":
      return {
        intent,
        answerable: true,
        facts,
        answer: `Current bowler: ${nameOf(state.bowlerId)}. Bowling: ${innings.battingTeam === match.teamA ? match.teamB : match.teamA}.`,
      };
    case "innings_info":
      return {
        intent,
        answerable: true,
        facts,
        answer: `Innings ${match.currentInnings}: ${innings.battingTeam} are batting ${innings.totalRuns}/${innings.wickets}.`,
      };
    case "top_scorer": {
      const runsByBatter = (state.runsByBatter ?? {}) as Record<string, number>;
      const ids = Object.keys(runsByBatter);
      const batterPlayers = await prisma.player.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      });
      const nameMap = new Map(batterPlayers.map((p) => [p.id, p.name]));
      const sorted = Object.entries(runsByBatter)
        .map(([id, runs]) => ({ name: nameMap.get(id) ?? "Unknown", runs }))
        .sort((a, b) => b.runs - a.runs);
      facts.topScorers = sorted.slice(0, 3);
      return {
        intent,
        answerable: sorted.length > 0,
        facts,
        answer:
          sorted.length > 0
            ? `Top scorer: ${sorted[0].name} with ${sorted[0].runs} runs${sorted[1] ? `, followed by ${sorted[1].name} on ${sorted[1].runs}` : ""}.`
            : "No batter scores recorded yet.",
      };
    }
    default:
      return { intent: "unknown", answerable: false, facts: base };
  }
}

export async function askMatch(matchId: string, userId: string | null, question: string) {
  const q = question.trim();
  if (q.length === 0) throw badRequest("Question cannot be empty", "empty_question");
  if (q.length > MAX_QUESTION_LENGTH) {
    throw badRequest(`Question must be at most ${MAX_QUESTION_LENGTH} characters`, "question_too_long");
  }
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw notFound("Match not found");

  const evidence = await buildEvidence(matchId, q);

  // Deterministic intents are answered directly from the database.
  if (evidence.answer) {
    await prisma.aiInteraction.create({
      data: { matchId, userId, question: q, answer: evidence.answer, intent: evidence.intent, status: "OK" },
    });
    return { answer: evidence.answer };
  }

  // Unknown intent: only the LLM with retrieved facts; provider decides.
  try {
    const answer = await getAiProvider().answerMatchQuestion({
      matchId,
      question: q,
      evidence: { ...evidence.facts, answerable: evidence.answerable },
    });
    await prisma.aiInteraction.create({
      data: { matchId, userId, question: q, answer, intent: evidence.intent, status: "OK" },
    });
    return { answer };
  } catch {
    const answer = "The match assistant is temporarily unavailable. Please try again shortly.";
    await prisma.aiInteraction.create({
      data: { matchId, userId, question: q, answer: null, intent: evidence.intent, status: "AI_ERROR" },
    });
    return { answer };
  }
}
