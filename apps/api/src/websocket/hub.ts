import type { WebSocket } from "ws";
import type { BallMessage, ChatMessageEvent, CommentaryMessage, MatchStatusMessage, WsServerMessage } from "@krikbuzz/shared";
import { logger } from "../lib/logger.js";

type Handler = (msg: WsServerMessage) => void;

// matchId -> (socket -> delivery handler). The handler decides whether a
// message is buffered (during replay) or sent immediately (live).
const subscribers = new Map<string, Map<WebSocket, Handler>>();

export function subscribe(matchId: string, ws: WebSocket, handler: Handler) {
  let m = subscribers.get(matchId);
  if (!m) {
    m = new Map();
    subscribers.set(matchId, m);
  }
  m.set(ws, handler);
}

export function unsubscribe(matchId: string, ws: WebSocket) {
  subscribers.get(matchId)?.delete(ws);
}

export function subscriberCount(matchId: string): number {
  return subscribers.get(matchId)?.size ?? 0;
}

function fanout(matchId: string, msg: WsServerMessage) {
  const m = subscribers.get(matchId);
  if (!m) return 0;
  let n = 0;
  for (const handler of m.values()) {
    try {
      handler(msg);
      n++;
    } catch (e) {
      logger.warn("ws_handler_error", { error: String(e) });
    }
  }
  return n;
}

export function publishBall(matchId: string, msg: BallMessage) {
  const t0 = Date.now();
  const n = fanout(matchId, msg);
  logger.debug("ball_broadcast", { matchId, seq: msg.seq, clients: n, ms: Date.now() - t0 });
}

export function publishCommentary(matchId: string, msg: CommentaryMessage) {
  fanout(matchId, msg);
}

export function publishChat(matchId: string, msg: ChatMessageEvent) {
  fanout(matchId, msg);
}

export function publishMatchStatus(matchId: string, msg: MatchStatusMessage) {
  fanout(matchId, msg);
}
