import { Router } from "express";
import { z } from "zod";
import { MATCH_DEMO_ID, MAX_CHAT_LENGTH, MAX_QUESTION_LENGTH, PREDICTION_BUCKETS } from "@krikbuzz/shared";
import { validateBody, validateQuery } from "../middleware/validate.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  getBallHistory,
  getMatchDetail,
  listMatches,
} from "../services/matchService.js";
import {
  getLeaderboard,
  getMyPredictions,
  submitPrediction,
} from "../services/predictionService.js";
import { getChatHistory, sendChatMessage } from "../services/chatService.js";
import { askMatch } from "../services/askService.js";
import { simulateOnce, simulatorStatus } from "../simulator/worker.js";

export const matchRoutes = Router();

matchRoutes.get("/", async (_req, res, next) => {
  try {
    res.json({ matches: await listMatches() });
  } catch (e) {
    next(e);
  }
});

matchRoutes.get("/:id", async (req, res, next) => {
  try {
    const match = await getMatchDetail(req.params.id);
    res.json({
      id: match.id,
      title: match.title,
      series: match.series,
      status: match.status.toLowerCase(),
      teamA: match.teamA,
      teamB: match.teamB,
      currentInnings: match.currentInnings,
      oversPerInnings: match.oversPerInnings,
      innings: match.innings.map((i) => ({
        inningsNumber: i.inningsNumber,
        battingTeam: i.battingTeam,
        totalRuns: i.totalRuns,
        wickets: i.wickets,
        legalBalls: i.legalBalls,
        status: i.status.toLowerCase(),
        target: i.target,
      })),
      players: match.players.map((p) => ({ id: p.id, name: p.name, team: p.team })),
    });
  } catch (e) {
    next(e);
  }
});

const ballsQuery = z.object({
  since: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().default(0),
});

matchRoutes.get(
  "/:id/balls",
  validateQuery(ballsQuery),
  async (req, res, next) => {
    try {
      const { balls, nextSince } = await getBallHistory(req.params.id, req.query.since as unknown as number);
      res.json({ balls, ...(nextSince != null ? { nextSince } : {}) });
    } catch (e) {
      next(e);
    }
  }
);

const predictionSchema = z.object({
  innings: z.number().int().min(1),
  over: z.number().int().min(1),
  bucket: z.enum(PREDICTION_BUCKETS as [string, ...string[]]),
});

matchRoutes.post(
  "/:id/predictions",
  requireAuth,
  validateBody(predictionSchema),
  async (req, res, next) => {
    try {
      const { innings, over, bucket } = req.body;
      const pred = await submitPrediction({
        matchId: req.params.id,
        userId: req.user!.id,
        inningsNumber: innings,
        overNumber: over,
        bucket: bucket as (typeof PREDICTION_BUCKETS)[number],
      });
      res.status(201).json({
        id: pred.id,
        innings: pred.inningsNumber,
        over: pred.overNumber,
        bucket: pred.bucket,
        status: pred.resultStatus.toLowerCase(),
      });
    } catch (e) {
      next(e);
    }
  }
);

matchRoutes.get("/:id/predictions/mine", requireAuth, async (req, res, next) => {
  try {
    const preds = await getMyPredictions(req.user!.id, req.params.id);
    res.json({
      predictions: preds.map((p) => ({
        id: p.id,
        innings: p.inningsNumber,
        over: p.overNumber,
        bucket: p.bucket,
        points: p.pointsAwarded,
        status: p.resultStatus.toLowerCase(),
      })),
    });
  } catch (e) {
    next(e);
  }
});

matchRoutes.get("/:id/leaderboard", async (req, res, next) => {
  try {
    res.json({ leaderboard: await getLeaderboard(req.params.id) });
  } catch (e) {
    next(e);
  }
});

const chatSchema = z.object({ text: z.string().min(1).max(MAX_CHAT_LENGTH) });

matchRoutes.post(
  "/:id/chat",
  requireAuth,
  rateLimit({ windowMs: 10_000, max: 30, keyFn: (r) => `chat:${r.user?.id ?? r.ip}` }),
  validateBody(chatSchema),
  async (req, res, next) => {
    try {
      const msg = await sendChatMessage(req.params.id, req.user!.id, req.body.text);
      res.status(201).json({ message: msg });
    } catch (e) {
      next(e);
    }
  }
);

matchRoutes.get("/:id/chat", async (req, res, next) => {
  try {
    const msgs = await getChatHistory(req.params.id);
    res.json({
      messages: msgs
        .slice()
        .reverse()
        .map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.user.name,
          text: m.text,
          createdAt: m.createdAt,
        })),
    });
  } catch (e) {
    next(e);
  }
});

const askSchema = z.object({ question: z.string().min(1).max(MAX_QUESTION_LENGTH) });

matchRoutes.post(
  "/:id/ask",
  rateLimit({ windowMs: 60_000, max: 20, keyFn: (r) => `ask:${r.user?.id ?? r.ip}` }),
  validateBody(askSchema),
  async (req, res, next) => {
    try {
      const result = await askMatch(req.params.id, req.user?.id ?? null, req.body.question);
      res.json(result);
    } catch (e) {
      next(e);
    }
  }
);

/**
 * Admin-only: triggers ONE immediate simulation tick.
 * The continuous loop remains owned by the background simulator worker;
 * this endpoint never creates timers or duplicate producers.
 */
matchRoutes.post(
  "/:id/simulate",
  requireAuth,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      await simulateOnce(req.params.id);
      const detail = await getMatchDetail(req.params.id);
      const inn = detail.innings.find((i) => i.inningsNumber === detail.currentInnings);
      res.json({
        ok: true,
        simulator: simulatorStatus(),
        innings: inn
          ? { totalRuns: inn.totalRuns, wickets: inn.wickets, legalBalls: inn.legalBalls }
          : null,
      });
    } catch (e) {
      next(e);
    }
  }
);

export { MATCH_DEMO_ID };
