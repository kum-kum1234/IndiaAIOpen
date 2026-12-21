import { useCallback, useEffect, useRef, useState } from "react";
import type { BallMessage, WsServerMessage } from "@krikbuzz/shared";

export type ConnStatus = "connecting" | "live" | "reconnecting" | "offline";

const LAST_SEQ_KEY = (matchId: string) => `krikbuzz.lastSeq.${matchId}`;

function loadLastSeq(matchId: string): number {
  const v = Number(localStorage.getItem(LAST_SEQ_KEY(matchId)) ?? "0");
  return Number.isSafeInteger(v) && v >= 0 ? v : 0;
}
function saveLastSeq(matchId: string, seq: number) {
  localStorage.setItem(LAST_SEQ_KEY(matchId), String(seq));
}

/**
 * Match WebSocket client.
 * - Persists last applied seq per match.
 * - Sends since=<lastSeq> on (re)connect; server replays then goes live.
 * - Applies only seq === lastSeq+1; on gap, reconnects to re-replay.
 * - Exponential backoff with jitter.
 */
export function useMatchSocket(matchId: string) {
  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [balls, setBalls] = useState<BallMessage[]>([]);
  const [commentary, setCommentary] = useState<{ seq: number; text: string }[]>([]);
  const [chat, setChat] = useState<{ id: string; name: string; text: string; createdAt: string }[]>([]);
  const lastSeq = useRef(loadLastSeq(matchId));
  const wsRef = useRef<WebSocket | null>(null);
  const attempt = useRef(0);
  const closedByUser = useRef(false);

  const applyBall = useCallback(
    (msg: BallMessage) => {
      if (msg.seq <= lastSeq.current) return; // duplicate
      if (msg.seq > lastSeq.current + 1) {
        // Gap: force reconnect to replay from lastSeq.
        wsRef.current?.close();
        return;
      }
      lastSeq.current = msg.seq;
      saveLastSeq(matchId, msg.seq);
      setBalls((prev) => [...prev.slice(-199), msg]);
    },
    [matchId]
  );

  useEffect(() => {
    lastSeq.current = loadLastSeq(matchId);
    closedByUser.current = false;
    setBalls([]);
    setCommentary([]);
    setChat([]);

    let timer: ReturnType<typeof setTimeout>;

    const connect = () => {
      setStatus(attempt.current === 0 ? "connecting" : "reconnecting");
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/ws?matchId=${matchId}&since=${lastSeq.current}`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt.current = 0;
        setStatus("live");
      };
      ws.onmessage = (ev) => {
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === "ball") applyBall(msg as BallMessage);
        else if (msg.type === "commentary") {
          setCommentary((prev) => [...prev.slice(-199), { seq: msg.seq, text: msg.text }]);
        } else if (msg.type === "chat") {
          setChat((prev) => [...prev.slice(-199), msg.message]);
        } else if (msg.type === "error") {
          setStatus("offline");
        }
      };
      ws.onclose = () => {
        if (closedByUser.current) return;
        setStatus("reconnecting");
        const delay = Math.min(1000 * 2 ** attempt.current, 15000) * (0.5 + Math.random());
        attempt.current += 1;
        timer = setTimeout(connect, delay);
      };
      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      closedByUser.current = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [matchId, applyBall]);

  return { status, balls, commentary, chat };
}
