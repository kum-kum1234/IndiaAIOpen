import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";

interface Me {
  user: { id: string; email: string; name: string; role: string; createdAt: string };
  predictions: { id: string; innings: number; over: number; bucket: string; points: number; status: string }[];
}

export default function Profile() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      nav("/login");
      return;
    }
    api.get<Me>("/me").then(setData).catch((e) => setError(e.message));
  }, [user, nav]);

  if (!user) return null;

  return (
    <div className="container">
      <h1>Profile</h1>
      {error && <div className="error-box">{error}</div>}
      <div className="grid cols-2">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>{data?.user.name ?? user.name}</h2>
          <p style={{ color: "var(--muted)" }}>{data?.user.email ?? user.email}</p>
          <p>Role: <strong>{data?.user.role ?? user.role}</strong></p>
          <button className="secondary" onClick={() => { logout(); nav("/"); }}>Log out</button>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Prediction history</h2>
          {!data && <div className="skeleton" style={{ height: "6rem" }} />}
          {data && data.predictions.length === 0 && <p style={{ color: "var(--muted)" }}>No predictions yet — open the demo match!</p>}
          {data && data.predictions.length > 0 && (
            <table className="table">
              <thead><tr><th>Innings</th><th>Over</th><th>Pick</th><th>Result</th></tr></thead>
              <tbody>
                {data.predictions.slice().reverse().map((p) => (
                  <tr key={p.id}>
                    <td>{p.innings}</td><td>{p.over}</td><td>{p.bucket}</td>
                    <td>{p.status === "scored" ? `${p.points} pts` : "pending"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
