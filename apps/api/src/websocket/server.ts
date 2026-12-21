import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "http";
import type { Server } from "http";
import type { BallMessage, WsServerMessage } from "@krikbuzz/shared";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { subscribe, unsubscribe } from "./hub.js";
import { getBallHistory } from "../services/matchService.js";

const MAX_REPLAY_BUFFER = 5000;
const HEARTBEAT_MS = 30_000;
const MAX_BUFFERED_BYTES = 1024 * 1024;

interface ClientState {
  matchId: string;
  replaying: boolean;
  buffer: WsServerMessage[];
  lastBallSeq: number;
}

function sendRaw(ws: WebSocket, msg: WsServerMessage) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
    logger.warn("slow_consumer_disconnect", { bufferedAmount: ws.bufferedAmount });
    ws.close(1013, "slow consumer");
    return;
  }
  ws.send(JSON.stringify(msg));
}

function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients (tests, scripts)
  try {
    const allowed = new Set(
      env.webOrigin.split(",").map((s) => s.trim()).filter(Boolean)
    );
    return allowed.has(new URL(origin).origin);
  } catch {
    return false;
  }
}

export function attachWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws" });
  const states = new WeakMap<WebSocket, ClientState>();
  const allSockets = new Set<WebSocket>();

  // Heartbeat: protocol-level ping; terminate sockets that stop ponging.
  const heartbeat = setInterval(() => {
    for (const ws of allSockets) {
      const anyWs = ws as WebSocket & { isAlive?: boolean };
      if (anyWs.isAlive === false) {
        ws.terminate();
        continue;
      }
      anyWs.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const matchId = url.searchParams.get("matchId") ?? "";
    const sinceRaw = url.searchParams.get("since") ?? "0";
    const since = Number(sinceRaw);

    const fail = (code: string, message: string) => {
      sendRaw(ws, { type: "error", code, message });
      ws.close(1008, message);
    };

    if (!matchId || !Number.isSafeInteger(since) || since < 0) {
      return fail("bad_request", "matchId and a non-negative integer since are required");
    }
    if (!isAllowedOrigin(req)) {
      return fail("forbidden", "Origin not allowed");
    }

    void (async () => {
      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
      if (!match) return fail("not_found", "Unknown matchId");

      const state: ClientState = {
        matchId,
        replaying: true,
        buffer: [],
        lastBallSeq: since,
      };
      states.set(ws, state);
      allSockets.add(ws);
      (ws as WebSocket & { isAlive?: boolean }).isAlive = true;
      ws.on("pong", () => {
        (ws as WebSocket & { isAlive?: boolean }).isAlive = true;
      });

      // Handler: buffer while replaying, send live afterwards.
      const handler = (msg: WsServerMessage) => {
        const st = states.get(ws);
        if (!st) return;
        if (st.replaying) {
          st.buffer.push(msg);
          if (st.buffer.length > MAX_REPLAY_BUFFER) {
            logger.warn("replay_buffer_overflow", { matchId });
            ws.close(1013, "replay buffer overflow");
          }
          return;
        }
        sendRaw(ws, msg);
      };
      subscribe(matchId, ws, handler);

      try {
        // Replay all committed events with seq > since, ascending, paginated.
        let cursor = since;
        for (;;) {
          const page = await getBallHistory(matchId, cursor);
          for (const ball of page.balls) {
            const msg = ball as unknown as BallMessage;
            sendRaw(ws, msg);
            state.lastBallSeq = Math.max(state.lastBallSeq, msg.seq);
          }
          if (!page.nextSince) break;
          cursor = page.nextSince;
        }

        // Flush buffered live events, de-duplicating by seq.
        const pending = state.buffer;
        state.buffer = [];
        const seen = new Set<number>();
        for (const m of pending) {
          if (m.type === "ball") {
            if (m.seq <= state.lastBallSeq || seen.has(m.seq)) continue;
            seen.add(m.seq);
            state.lastBallSeq = m.seq;
          }
          sendRaw(ws, m);
        }

        state.replaying = false;
        logger.info("ws_live", { matchId, since, lastSeq: state.lastBallSeq });
      } catch (e) {
        logger.error("ws_replay_failed", { matchId, since, error: String(e) });
        sendRaw(ws, { type: "error", code: "replay_failed", message: "Replay failed" });
        ws.close(1011, "replay failed");
      }
    })();

    ws.on("close", () => {
      allSockets.delete(ws);
      const st = states.get(ws);
      if (st) unsubscribe(st.matchId, ws);
    });
    ws.on("error", () => {
      const st = states.get(ws);
      if (st) unsubscribe(st.matchId, ws);
    });
  });

  return wss;
}
