import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import {
  PREDICTION_BUCKETS,
  type BallMessage,
  type BallHistoryResponse,
  type LeaderboardEntry,
  type PredictionBucket,
} from "@krikbuzz/shared";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useMatchSocket, type ConnStatus } from "../lib/useMatchSocket";

interface MatchDetail {
  id: string;
  title: string;
  status: string;
  teamA: string;
  teamB: string;
  currentInnings: number;
  oversPerInnings: number;
  innings: {
    inningsNumber: number;
    battingTeam: string;
    totalRuns: number;
    wickets: number;
    legalBalls: number;
    status: string;
    target: number | null;
  }[];
}

interface MyPrediction {
  id: string;
  innings: number;
  over: number;
  bucket: string;
  points: number;
  status: string;
}

interface ChatMsg {
  id: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
}

function oversLabel(legalBalls: number) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}
function runRateOf(runs: number, legalBalls: number) {
  if (legalBalls <= 0) return null;
  return Math.round((runs / (legalBalls / 6)) * 100) / 100;
}

function ballLabel(b: BallMessage | BallHistoryResponse["balls"][number]) {
  if (b.wicket) return "WKT";
  if (b.extraType === "wide") return "wd";
  if (b.extraType === "no_ball") return "nb";
  if (b.extraType === "bye" || b.extraType === "leg_bye") return b.extraType === "bye" ? "b" : "lb";
  if (b.extraType === "penalty") return "pen";
  return String(b.totalRuns);
}

export default function MatchCentre() {
  const { matchId = "demo" } = useParams();
  const { user } = useAuth();
  const { status, balls, commentary, chat: liveChat } = useMatchSocket(matchId);

  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [history, setHistory] = useState<BallHistoryResponse["balls"]>([]);
  const [tab, setTab] = useState<"commentary" | "predictions" | "leaderboard" | "chat" | "ask">("commentary");
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[] | null>(null);
  const [myPreds, setMyPreds] = useState<MyPrediction[]>([]);
  const [chatHistory, setChatHistory] = useState<ChatMsg[]>([]);
  const [chatText, setChatText] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [askInput, setAskInput] = useState("");
  const [askLog, setAskLog] = useState<{ q: string; a: string }[]>([]);
  const [askBusy, setAskBusy] = useState(false);
  const [predBucket, setPredBucket] = useState<PredictionBucket | null>(null);
  const [predMsg, setPredMsg] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Load match detail + initial ball history.
  useEffect(() => {
    api.get<MatchDetail>(`/matches/${matchId}`).then(setDetail).catch(() => {});
    (async () => {
      let since = 0;
      let all: BallHistoryResponse["balls"] = [];
      for (let i = 0; i < 10; i++) {
        const page = await api.get<BallHistoryResponse>(`/matches/${matchId}/balls?since=${since}`);
        all = all.concat(page.balls);
        if (!page.nextSince) break;
        since = page.nextSince;
      }
      setHistory(all.slice(-300));
    })().catch(() => {});
  }, [matchId]);

  const latest = balls.length ? balls[balls.length - 1] : history.length ? (history[history.length - 1] as unknown as BallMessage) : null;

  const currentInnings = useMemo(() => {
    if (!detail) return null;
    return detail.innings.find((i) => i.inningsNumber === detail.currentInnings) ?? detail.innings[detail.innings.length - 1] ?? null;
  }, [detail]);

  // Merge live balls + history for display (dedupe by seq).
  const feed = useMemo(() => {
    const map = new Map<number, BallMessage>();
    for (const b of history as unknown as BallMessage[]) map.set(b.seq, b);
    for (const b of balls) map.set(b.seq, b);
    return [...map.values()].sort((a, b) => a.seq - b.seq).slice(-150);
  }, [history, balls]);

  // Commentary lookup by seq.
  const commentaryBySeq = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of commentary) m.set(c.seq, c.text);
    return m;
  }, [commentary]);

  // Scoreboard state: prefer live ball snapshot, fall back to innings row.
  const score = latest?.score ?? currentInnings?.totalRuns ?? 0;
  const wickets = latest?.wickets ?? currentInnings?.wickets ?? 0;
  const legalBalls = latest?.legalBalls ?? currentInnings?.legalBalls ?? 0;
  const rr = latest?.runRate ?? runRateOf(score, legalBalls);
  const battingTeam = currentInnings?.battingTeam ?? detail?.teamA;
  const bowlingTeam = battingTeam === detail?.teamA ? detail?.teamB : detail?.teamA;
  const target = currentInnings?.target ?? null;
  const runsRequired = target != null ? Math.max(0, target - score) : null;

  // Prediction window: the next over that has not yet begun.
  const inProgressOver = Math.floor(legalBalls / 6) + 1;
  const upcomingOver = legalBalls % 6 === 0 ? inProgressOver : inProgressOver + 1;
  const overStarted = feed.some((b) => b.innings === detail?.currentInnings && b.over === upcomingOver && b.legal);
  const myPredForWindow = myPreds.find(
    (p) => p.innings === detail?.currentInnings && p.over === upcomingOver
  );

  useEffect(() => {
    if (user) {
      api.get<{ predictions: MyPrediction[] }>(`/matches/${matchId}/predictions/mine`)
        .then((r) => setMyPreds(r.predictions)).catch(() => {});
    }
    api.get<{ messages: ChatMsg[] }>(`/matches/${matchId}/chat`)
      .then((r) => setChatHistory(r.messages)).catch(() => {});
  }, [matchId, user]);

  useEffect(() => {
    if (tab === "leaderboard") {
      api.get<{ leaderboard: LeaderboardEntry[] }>(`/matches/${matchId}/leaderboard`)
        .then((r) => setLeaderboard(r.leaderboard)).catch(() => {});
    }
  }, [tab, matchId, balls.length]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory, liveChat]);

  const allChat = useMemo(() => {
    const map = new Map<string, ChatMsg>();
    for (const m of chatHistory) map.set(m.id, m);
    for (const m of liveChat) map.set(m.id, m as ChatMsg);
    return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-100);
  }, [chatHistory, liveChat]);

  async function submitPrediction(e: FormEvent) {
    e.preventDefault();
    if (!predBucket || !user) return;
    setPredMsg(null);
    try {
      await api.post(`/matches/${matchId}/predictions`, {
        innings: detail?.currentInnings ?? 1,
        over: upcomingOver,
        bucket: predBucket,
      });
      setPredMsg("Prediction locked in!");
      const r = await api.get<{ predictions: MyPrediction[] }>(`/matches/${matchId}/predictions/mine`);
      setMyPreds(r.predictions);
    } catch (err) {
      setPredMsg(err instanceof ApiError ? err.message : "Prediction failed");
    }
  }

  async function sendChat(e: FormEvent) {
    e.preventDefault();
    if (!chatText.trim() || !user) return;
    setChatError(null);
    try {
      await api.post(`/matches/${matchId}/chat`, { text: chatText });
      setChatText("");
    } catch (err) {
      setChatError(err instanceof ApiError ? err.message : "Message failed");
    }
  }

  async function ask(e?: FormEvent, preset?: string) {
    e?.preventDefault();
    const q = (preset ?? askInput).trim();
    if (!q || askBusy) return;
    setAskBusy(true);
    setAskInput("");
    try {
      const r = await api.post<{ answer: string }>(`/matches/${matchId}/ask`, { question: q });
      setAskLog((prev) => [...prev.slice(-30), { q, a: r.answer }]);
    } catch {
      setAskLog((prev) => [...prev.slice(-30), { q, a: "Sorry, I couldn't answer that right now." }]);
    } finally {
      setAskBusy(false);
    }
  }

  const connLabel: Record<ConnStatus, string> = {
    connecting: "Connecting…",
    live: "Live",
    reconnecting: "Reconnecting…",
    offline: "Offline",
  };

  return (
    <div className="container">
      <div className="match-head">
        <div>
          <h1>
            {detail ? `${detail.teamA} vs ${detail.teamB}` : "Match centre"}
          </h1>
          {detail && <p className="match-sub">{detail.title} · Innings {detail.currentInnings}</p>}
        </div>
        <span className={`status-pill ${status === "live" ? "live" : status === "reconnecting" ? "reconnecting" : ""}`} aria-live="polite">
          <span className={`live-dot ${status === "live" ? "" : "idle"}`} aria-hidden />
          {connLabel[status]}
        </span>
      </div>

      <div className="card" aria-live="polite">
        <div className="scoreboard">
          <div className={`team-panel ${battingTeam === detail?.teamA ? "batting" : ""}`}>
            <div className="tname">{battingTeam ?? detail?.teamA}</div>
            <div className="tscore">{score}<span style={{ fontSize: "1.3rem", color: "var(--muted)" }}>/ {wickets}</span></div>
            <div className="tsub">batting · Inn {detail?.currentInnings ?? 1}</div>
          </div>
          <div className="vs-divider">VS</div>
          <div className="team-panel">
            <div className="tname">{bowlingTeam ?? detail?.teamB}</div>
            <div className="tsub" style={{ marginTop: "0.9rem" }}>bowling</div>
          </div>
          <div className="stat-box">
            <div className="sv">{oversLabel(legalBalls)}</div>
            <div className="sl">Overs</div>
          </div>
          <div className="stat-box">
            <div className="sv">{rr ?? "—"}</div>
            <div className="sl">Run rate</div>
          </div>
        </div>
        {target != null && (
          <div className="target-box">
            🎯 Target {target} · Need {runsRequired} off {Math.max(0, (detail?.oversPerInnings ?? 0) * 6 - legalBalls)} balls
          </div>
        )}
      </div>

      {/* Wagon wheel — last 12 deliveries */}
      <div className="card" aria-label="Recent deliveries">
        <div className="wagon">
          {feed.slice(-12).map((b) => {
            const cls = b.wicket ? "wicket" : b.runsOffBat === 4 ? "four" : b.runsOffBat === 6 ? "six" : b.runsOffBat === 0 && b.extras === 0 ? "dot" : (b.extraType && b.extraType !== "none") ? "extra" : "";
            return (
              <span key={b.seq} className={`wagon-ball ${cls}`} title={`${b.over}.${b.ball} · ${b.totalRuns} run${b.totalRuns === 1 ? "" : "s"}${b.wicket ? " · wicket" : ""}`}>
                <span className="r">{b.wicket ? "W" : b.runsOffBat === 4 ? "4" : b.runsOffBat === 6 ? "6" : b.totalRuns === 0 && b.extras > 0 ? "·" : b.totalRuns}</span>
                {b.over}.{b.ball}
              </span>
            );
          })}
          {feed.length === 0 && <span style={{ color: "var(--muted)" }}>Waiting for first ball…</span>}
        </div>
      </div>

      <div className="tabs" role="tablist">
        {(["commentary", "predictions", "leaderboard", "chat", "ask"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t === "chat" ? "Fan Zone" : t === "ask" ? "Ask the Match" : t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === "commentary" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Ball-by-ball</h2>
          {feed.length === 0 && <div className="empty-box">No deliveries yet — the match is about to begin.</div>}
          <div className="feed" role="log" aria-label="Ball feed">
            {[...feed].reverse().map((b) => (
              <div key={b.seq} className={`ball-row ${b.wicket ? "wicket" : b.runsOffBat === 4 || b.runsOffBat === 6 ? "boundary" : (b.extraType && b.extraType !== "none") ? "extra" : ""}`}>
                <span className="over-label">{b.over}.{b.ball}</span>
                <span className="runs">{ballLabel(b)}</span>
                <span style={{ flex: 1 }}>
                  {b.wicket && <span className="badge wkt">Wicket{b.wicketType ? ` · ${b.wicketType}` : ""}</span>}
                  {(b.extraType === "wide" || b.extraType === "no_ball" || b.extraType === "bye" || b.extraType === "leg_bye" || b.extraType === "penalty") && (
                    <span className="badge extra">{b.extraType.replace("_", " ")}</span>
                  )}
                  {commentaryBySeq.get(b.seq) && (
                    <span style={{ color: "var(--muted)", marginLeft: "0.5rem", fontSize: "0.85rem" }}>
                      {commentaryBySeq.get(b.seq)}
                    </span>
                  )}
                </span>
                <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>{b.score}/{b.wickets}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "predictions" && (
        <div className="grid cols-2">
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Predict over {upcomingOver}</h2>
            <p style={{ color: "var(--muted)" }}>
              Innings {detail?.currentInnings ?? 1} · How many runs will be scored in over {upcomingOver}?
            </p>
            {overStarted || myPredForWindow ? (
              <div>
                {myPredForWindow ? (
                  <p>
                    Your prediction: <strong>{myPredForWindow.bucket}</strong>
                    {myPredForWindow.status === "scored" ? ` · ${myPredForWindow.points} pts` : " · pending"}
                  </p>
                ) : (
                  <span className="lock-banner">🔒 Predictions locked — this over has started.</span>
                )}
              </div>
            ) : user ? (
              <form onSubmit={submitPrediction}>
                <div className="prediction-choices" role="radiogroup" aria-label="Run bucket">
                  {PREDICTION_BUCKETS.map((b) => (
                    <button
                      key={b}
                      type="button"
                      aria-pressed={predBucket === b}
                      onClick={() => setPredBucket(b)}
                    >
                      {b} runs
                    </button>
                  ))}
                </div>
                <div style={{ marginTop: "0.75rem" }}>
                  <button type="submit" disabled={!predBucket}>Submit prediction</button>
                </div>
              </form>
            ) : (
              <p><a href="/login">Log in</a> to make a prediction.</p>
            )}
            {predMsg && <p role="status" style={{ color: "var(--accent)" }}>{predMsg}</p>}
          </div>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Your predictions</h2>
            {myPreds.length === 0 && <p style={{ color: "var(--muted)" }}>No predictions yet.</p>}
            <table className="table">
              <tbody>
                {myPreds.slice(-10).reverse().map((p) => (
                  <tr key={p.id}>
                    <td>Inn {p.innings} · Over {p.over}</td>
                    <td>{p.bucket}</td>
                    <td>{p.status === "scored" ? `${p.points} pts` : "pending"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "leaderboard" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Leaderboard</h2>
          {!leaderboard && <div className="skeleton" style={{ height: "8rem" }} />}
          {leaderboard && leaderboard.length === 0 && <div className="empty-box">No scored predictions yet.</div>}
          {leaderboard && leaderboard.length > 0 && (
            <table className="table">
              <thead>
                <tr><th>#</th><th>Fan</th><th>Points</th><th>Exact</th><th>Predictions</th></tr>
              </thead>
              <tbody>
                {leaderboard.map((e) => (
                  <tr key={e.userId} className={`${e.userId === user?.id ? "me" : ""} ${e.rank === 1 ? "rank-1" : ""}`}>
                    <td>{e.rank}</td>
                    <td>{e.name}{e.userId === user?.id ? " (you)" : ""}</td>
                    <td>{e.points}</td>
                    <td>{e.exactMatches}</td>
                    <td>{e.predictionsCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "chat" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Fan Zone</h2>
          <div className="chat-list" role="log" aria-label="Match chat">
            {allChat.length === 0 && <p style={{ color: "var(--muted)" }}>No messages yet — be the first!</p>}
            {allChat.map((m) => (
              <div key={m.id} className="chat-msg">
                <div className="meta">{m.name} · {new Date(m.createdAt).toLocaleTimeString()}</div>
                <div className="text">{m.text}</div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          {user ? (
            <form className="chat-input" onSubmit={sendChat}>
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={500}
                placeholder="Share the excitement…"
                aria-label="Chat message"
              />
              <button type="submit" disabled={!chatText.trim()}>Send</button>
            </form>
          ) : (
            <p style={{ color: "var(--muted)" }}><a href="/login">Log in</a> to join the chat.</p>
          )}
          {chatError && <p className="form-error" role="alert">{chatError}</p>}
        </div>
      )}

      {tab === "ask" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Ask the Match</h2>
          <p style={{ color: "var(--muted)", marginTop: 0 }}>Answers are based on current match data only.</p>
          <div className="suggestions">
            {["What is the score?", "Who is the top scorer?", "How many runs are needed?", "What was the last delivery?", "What is the run rate?"].map((s) => (
              <button key={s} type="button" onClick={() => void ask(undefined, s)}>{s}</button>
            ))}
          </div>
          <div className="ask-box" style={{ marginTop: "1rem" }} role="log" aria-label="Match assistant">
            {askLog.map((m, i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                <div className="ask-msg q">{m.q}</div>
                <div className="ask-msg a">{m.a}</div>
              </div>
            ))}
            {askBusy && <div className="ask-msg a" style={{ color: "var(--muted)" }}>Thinking…</div>}
          </div>
          <form className="chat-input" onSubmit={ask} style={{ marginTop: "1rem" }}>
            <input
              value={askInput}
              onChange={(e) => setAskInput(e.target.value)}
              maxLength={500}
              placeholder="Ask about this match…"
              aria-label="Ask a question"
            />
            <button type="submit" disabled={askBusy || !askInput.trim()}>Ask</button>
          </form>
        </div>
      )}
    </div>
  );
}
