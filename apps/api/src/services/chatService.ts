import {
  CHAT_RATE_LIMIT_COUNT,
  CHAT_RATE_LIMIT_WINDOW_MS,
  MAX_CHAT_LENGTH,
} from "@krikbuzz/shared";
import { prisma } from "../lib/prisma.js";
import { notFound, tooMany, unprocessable, badRequest } from "../lib/errors.js";
import { getAiProvider } from "../ai/index.js";
import { publishChat } from "../websocket/hub.js";

// In-memory per-user rolling-window limiter (single-instance MVP;
// documented limitation — use Redis for multi-instance, see OPERATIONS.md).
const windows = new Map<string, number[]>();

function checkRateLimit(userId: string): number {
  const now = Date.now();
  const arr = (windows.get(userId) ?? []).filter((t) => now - t < CHAT_RATE_LIMIT_WINDOW_MS);
  if (arr.length >= CHAT_RATE_LIMIT_COUNT) {
    const retryAfter = Math.ceil((arr[0] + CHAT_RATE_LIMIT_WINDOW_MS - now) / 1000);
    windows.set(userId, arr);
    return Math.max(1, retryAfter);
  }
  arr.push(now);
  windows.set(userId, arr);
  return 0;
}

// Conservative local pre-filter used as fallback when the moderation
// provider is unavailable.
const LOCAL_BLOCKED =
  /\b(kill yourself|kys|go die|stab you|rape you|i will hurt|i'll hurt|bomb threat|doxx)\b/i;

export async function sendChatMessage(matchId: string, userId: string, rawText: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw notFound("Match not found");

  const text = rawText.trim();
  if (text.length === 0) throw badRequest("Message cannot be empty", "empty_message");
  if (text.length > MAX_CHAT_LENGTH) {
    throw badRequest(`Message must be at most ${MAX_CHAT_LENGTH} characters`, "message_too_long");
  }

  const retryAfter = checkRateLimit(userId);
  if (retryAfter > 0) {
    const err = tooMany("You're sending messages too fast — please wait a moment", "chat_rate_limited");
    (err as unknown as { retryAfter?: number }).retryAfter = retryAfter;
    throw err;
  }

  // Moderation before save/broadcast. On provider failure, fall back to
  // the local conservative filter (documented policy).
  let approved = true;
  try {
    const result = await getAiProvider().moderateMessage({ text });
    approved = result.approved;
  } catch {
    approved = !LOCAL_BLOCKED.test(text);
  }
  if (!approved || LOCAL_BLOCKED.test(text)) {
    throw unprocessable("Your message was removed by moderation", "moderation_rejected");
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, name: true },
  });

  const msg = await prisma.chatMessage.create({
    data: { matchId, userId, text, moderationStatus: "APPROVED" },
  });

  const event = {
    type: "chat" as const,
    message: {
      id: msg.id,
      matchId: msg.matchId,
      userId: msg.userId,
      name: user.name,
      text: msg.text,
      createdAt: msg.createdAt.toISOString(),
    },
  };
  publishChat(matchId, event);
  return { id: msg.id, userId: msg.userId, name: user.name, text: msg.text, createdAt: msg.createdAt };
}

export async function getChatHistory(matchId: string, limit = 50) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw notFound("Match not found");
  return prisma.chatMessage.findMany({
    where: { matchId, moderationStatus: "APPROVED" },
    orderBy: { createdAt: "desc" },
    take: Math.min(limit, 100),
    include: { user: { select: { name: true } } },
  });
}
