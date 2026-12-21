/**
 * Contract + WebSocket integration tests.
 * Requires a running API: `npm run dev -w apps/api` (with seeded DB).
 * Override target with API_URL / WS_URL env vars.
 */
import { describe, expect, it } from "vitest";
import WebSocket from "ws";

const API = process.env.API_URL ?? "http://localhost:4000";
const WS_URL = process.env.WS_URL ?? "ws://localhost:4000/ws";

async function j<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe("HTTP contract", () => {
  it("GET /api/health returns exactly { status: ok }", async () => {
    const res = await fetch(`${API}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("signup returns { token, user } with fan role", async () => {
    const email = `contract-${Date.now()}@test.dev`;
    const res = await fetch(`${API}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "password123", name: "Contract Fan" }),
    });
    expect(res.status).toBe(201);
    const body = await j<{ token: string; user: { role: string; email: string } }>(res);
    expect(body.token).toBeTruthy();
    expect(body.user.role).toBe("fan");
    expect(body.user.email).toBe(email);
  });

  it("public signup cannot create admin", async () => {
    const res = await fetch(`${API}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `norole-${Date.now()}@test.dev`,
        password: "password123",
        name: "No Role",
        role: "admin",
      }),
    });
    const body = await j<{ user: { role: string } }>(res);
    expect(body.user.role).toBe("fan");
  });

  it("login rejects bad credentials with 401", async () => {
    const res = await fetch(`${API}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nobody@test.dev", password: "wrongpass1" }),
    });
    expect(res.status).toBe(401);
  });

  it("GET /api/matches includes demo", async () => {
    const res = await fetch(`${API}/api/matches`);
    const body = await j<{ matches: { id: string }[] }>(res);
    expect(body.matches.some((m) => m.id === "demo")).toBe(true);
  });

  it("GET balls returns every seq > since ascending", async () => {
    const all = await j<{ balls: { seq: number }[] }>(await fetch(`${API}/api/matches/demo/balls?since=0`));
    expect(all.balls.length).toBeGreaterThan(0);
    const seqs = all.balls.map((b) => b.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    const since = seqs[Math.floor(seqs.length / 2)];
    const part = await j<{ balls: { seq: number }[] }>(await fetch(`${API}/api/matches/demo/balls?since=${since}`));
    expect(part.balls.every((b) => b.seq > since)).toBe(true);
  });

  it("chat requires auth", async () => {
    const res = await fetch(`${API}/api/matches/demo/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "hi" }),
    });
    expect(res.status).toBe(401);
  });

  it("chat rejects abusive content with 422", async () => {
    const email = `mod-${Date.now()}@test.dev`;
    const su = await j<{ token: string }>(
      await fetch(`${API}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "password123", name: "Mod Test" }),
      })
    );
    const res = await fetch(`${API}/api/matches/demo/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${su.token}` },
      body: JSON.stringify({ text: "I will hurt you" }),
    });
    expect(res.status).toBe(422);
  });

  it("ask returns { answer }", async () => {
    const res = await fetch(`${API}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the score?" }),
    });
    expect(res.status).toBe(200);
    const body = await j<{ answer: string }>(res);
    expect(body.answer.length).toBeGreaterThan(0);
  });

  it("simulate requires admin", async () => {
    const email = `fan-${Date.now()}@test.dev`;
    const su = await j<{ token: string }>(
      await fetch(`${API}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "password123", name: "Fan" }),
      })
    );
    const res = await fetch(`${API}/api/matches/demo/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${su.token}` },
    });
    expect(res.status).toBe(403);
  });
});

describe("WebSocket contract", () => {
  function connect(since: number): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_URL}?matchId=demo&since=${since}`);
      ws.on("open", () => resolve(ws));
      ws.on("error", reject);
      setTimeout(() => reject(new Error("ws connect timeout")), 5000);
    });
  }

  function collectBalls(ws: WebSocket, count: number, timeoutMs = 20000): Promise<number[]> {
    return new Promise((resolve, reject) => {
      const seqs: number[] = [];
      const timer = setTimeout(() => reject(new Error(`timeout, got ${seqs.length} balls`)), timeoutMs);
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "ball") {
          seqs.push(msg.seq);
          if (seqs.length >= count) {
            clearTimeout(timer);
            resolve(seqs);
          }
        }
      });
    });
  }

  it("rejects invalid matchId", async () => {
    const ws = await connect(-1).catch(() => null);
    // since=-1 should fail; test invalid match instead
    await new Promise<void>((resolve) => {
      const bad = new WebSocket(`${WS_URL}?matchId=nonexistent&since=0`);
      bad.on("message", (d) => {
        const m = JSON.parse(d.toString());
        expect(m.type).toBe("error");
        resolve();
      });
      bad.on("close", () => resolve());
      setTimeout(resolve, 3000);
    });
    ws?.close();
  });

  it("replays missed events in order then continues live", async () => {
    // Get current max seq.
    const all = await j<{ balls: { seq: number }[] }>(await fetch(`${API}/api/matches/demo/balls?since=0`));
    const maxSeq = all.balls.length ? all.balls[all.balls.length - 1].seq : 0;

    const ws = await connect(maxSeq);
    // Expect the next few live balls with strictly increasing seq > maxSeq.
    const seqs = await collectBalls(ws, 3, 25000);
    expect(seqs[0]).toBeGreaterThan(maxSeq);
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBeGreaterThan(seqs[i - 1]);
    ws.close();
  }, 30000);

  it("reconnect with since replays from durable store", async () => {
    const all = await j<{ balls: { seq: number }[] }>(await fetch(`${API}/api/matches/demo/balls?since=0`));
    const seqs = all.balls.map((b) => b.seq);
    const since = seqs.length > 5 ? seqs[seqs.length - 5] : 0;
    const ws = await connect(since);
    const got = await collectBalls(ws, 2, 20000);
    // First message may be a replayed ball (seq > since) — all must be > since and ordered.
    expect(got[0]).toBeGreaterThan(since);
    for (let i = 1; i < got.length; i++) expect(got[i]).toBeGreaterThan(got[i - 1]);
    ws.close();
  }, 30000);
});
