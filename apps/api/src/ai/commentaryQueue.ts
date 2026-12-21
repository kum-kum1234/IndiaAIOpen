import type { BallMessage } from "@krikbuzz/shared";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { getAiProvider } from "./index.js";
import { publishCommentary } from "../websocket/hub.js";

const queue: { matchId: string; seq: number; ball: BallMessage }[] = [];
let processing = false;
let inFlight = 0;
const MAX_IN_FLIGHT = 4;

function fallbackCommentary(ball: BallMessage): string {
  const label = `${ball.over}.${ball.ball}`;
  if (ball.wicket) return `${label}: WICKET! ${ball.wicketType ?? "dismissal"}.`;
  if (ball.runsOffBat === 4) return `${label}: FOUR.`;
  if (ball.runsOffBat === 6) return `${label}: SIX!`;
  if (ball.runsOffBat === 0 && ball.extras === 0) return `${label}: Dot ball.`;
  return `${label}: ${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"}.`;
}

async function processOne(item: { matchId: string; seq: number; ball: BallMessage }) {
  const provider = getAiProvider();
  let text: string;
  let status = "READY";
  try {
    text = await provider.generateCommentary({
      matchId: item.matchId,
      seq: item.seq,
      ball: item.ball,
    });
  } catch (e) {
    logger.warn("commentary_failed", { matchId: item.matchId, seq: item.seq, error: String(e) });
    text = fallbackCommentary(item.ball);
    status = "READY"; // deterministic fallback still delivered
  }

  await prisma.aiCommentary.upsert({
    where: { matchId_ballSeq: { matchId: item.matchId, ballSeq: item.seq } },
    create: { matchId: item.matchId, ballSeq: item.seq, text, provider: provider.name, status },
    update: { text, provider: provider.name, status },
  });
  await prisma.ballEvent.updateMany({
    where: { matchId: item.matchId, seq: item.seq },
    data: { commentaryStatus: "READY" },
  });
  publishCommentary(item.matchId, { type: "commentary", seq: item.seq, matchId: item.matchId, text });
}

async function drain() {
  if (processing) return;
  processing = true;
  try {
    while (queue.length > 0 && inFlight < MAX_IN_FLIGHT) {
      const item = queue.shift()!;
      inFlight++;
      processOne(item)
        .catch((e) => logger.error("commentary_queue_error", { error: String(e) }))
        .finally(() => {
          inFlight--;
          void drain();
        });
    }
  } finally {
    processing = false;
  }
}

export function enqueueCommentary(matchId: string, seq: number, ball: BallMessage) {
  queue.push({ matchId, seq, ball });
  void drain();
}
