import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";

export default function Admin() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) {
    nav("/login");
    return null;
  }
  if (user.role !== "admin") {
    return (
      <div className="container">
        <div className="error-box">Admins only.</div>
      </div>
    );
  }

  async function simulate() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api.post<{ ok: boolean; innings: { totalRuns: number; wickets: number; legalBalls: number } | null }>(
        "/matches/demo/simulate"
      );
      setResult(
        r.innings
          ? `Tick complete — innings at ${r.innings.totalRuns}/${r.innings.wickets}, ${Math.floor(r.innings.legalBalls / 6)}.${r.innings.legalBalls % 6} ov`
          : "Tick complete."
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Simulation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <h1>Admin</h1>
      <div className="card" style={{ maxWidth: 520 }}>
        <h2 style={{ marginTop: 0 }}>Simulation controls</h2>
        <p style={{ color: "var(--muted)" }}>
          Trigger one immediate simulator tick for the demo match. The continuous
          loop is owned by the background worker and is unaffected.
        </p>
        <button onClick={simulate} disabled={busy}>{busy ? "Ticking…" : "Trigger tick"}</button>
        {result && <p role="status" style={{ color: "var(--accent)" }}>{result}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
