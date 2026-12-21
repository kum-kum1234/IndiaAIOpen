import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { MatchSummary } from "@krikbuzz/shared";
import { api } from "../lib/api";

export default function Home() {
  const [matches, setMatches] = useState<MatchSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ matches: MatchSummary[] }>("/matches")
      .then((r) => setMatches(r.matches))
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div className="container">
      <h1>Live Matches</h1>
      {error && <div className="error-box">Could not load matches: {error}</div>}
      {!error && matches === null && (
        <div className="grid">
          <div className="skeleton" style={{ height: "120px" }} />
          <div className="skeleton" style={{ height: "120px" }} />
        </div>
      )}
      {matches && matches.length === 0 && (
        <div className="empty-box">No matches available right now.</div>
      )}
      {matches && matches.length > 0 && (
        <div className="grid">
          {matches.map((m) => (
            <Link key={m.id} to={`/matches/${m.id}`} className="card match-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="teams">
                  {m.teamA} vs {m.teamB}
                </span>
                <span className={`status-pill ${m.status === "live" ? "live" : ""}`}>
                  {m.status === "live" && <span className="live-dot" aria-hidden />}
                  {m.status}
                </span>
              </div>
              <div className="score-line">
                Innings {m.currentInnings}: {m.teamA} {m.score}/{m.wickets} ({m.overs} ov)
                {m.runRate != null && ` · RR ${m.runRate}`}
              </div>
              <div className="score-line" style={{ marginTop: "0.6rem" }}>
                Open match centre →
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
