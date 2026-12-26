import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { MatchSummary } from "@krikbuzz/shared";
import { api } from "../lib/api";

function initials(name: string) {
  return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}

export default function Home() {
  const [matches, setMatches] = useState<MatchSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ matches: MatchSummary[] }>("/matches")
      .then((r) => setMatches(r.matches))
      .catch((e) => setError(e.message));
  }, []);

  const live = matches?.filter((m) => m.status === "live") ?? [];
  const others = matches?.filter((m) => m.status !== "live") ?? [];

  return (
    <div className="container">
      <div className="hero">
        <div className="live-pill"><span className="live-dot" aria-hidden /> Live now</div>
        <h1>Every ball. Every moment.</h1>
        <p>Real-time cricket, ball-by-ball, with AI commentary, predictions and fan chat.</p>
      </div>

      {error && <div className="error-box">Could not load matches: {error}</div>}
      {!error && matches === null && (
        <div className="grid">
          <div className="skeleton" style={{ height: "150px" }} />
          <div className="skeleton" style={{ height: "150px" }} />
        </div>
      )}
      {matches && matches.length === 0 && (
        <div className="empty-box">No matches available right now.</div>
      )}

      {live.map((m, idx) => (
        <Link key={m.id} to={`/matches/${m.id}`} className="card match-card" style={idx === 0 ? { borderColor: "rgba(52,211,153,0.4)" } : undefined}>
          {idx === 0 && <span className="featured-tag">Featured</span>}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="teams">
              <span className="team-badge a">{initials(m.teamA)}</span>
              {m.teamA}
              <span style={{ color: "var(--muted)", fontWeight: 400 }}>vs</span>
              {m.teamB}
              <span className="team-badge b">{initials(m.teamB)}</span>
            </span>
            <span className={`status-pill ${m.status === "live" ? "live" : ""}`}>
              {m.status === "live" && <span className="live-dot" aria-hidden />}
              {m.status}
            </span>
          </div>
          <div className="score-line">
            Innings {m.currentInnings}: <strong style={{ color: "var(--text)" }}>{m.score}/{m.wickets}</strong> ({m.overs} ov)
            {m.runRate != null && ` · RR ${m.runRate}`}
          </div>
          <div className="cta">Open match centre →</div>
        </Link>
      ))}

      {others.length > 0 && (
        <>
          <h2 style={{ marginTop: "1.5rem" }}>Other matches</h2>
          <div className="grid">
            {others.map((m) => (
              <Link key={m.id} to={`/matches/${m.id}`} className="card match-card">
                <div className="teams" style={{ fontSize: "1.05rem" }}>
                  {m.teamA} <span style={{ color: "var(--muted)", fontWeight: 400 }}>vs</span> {m.teamB}
                </div>
                <div className="score-line">{m.status} · Innings {m.currentInnings}</div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
