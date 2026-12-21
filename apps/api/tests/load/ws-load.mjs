/**
 * 50-client WebSocket load test.
 * Usage: node tests/load/ws-load.mjs [wsUrl] [clients] [seconds]
 * Verifies every client receives every committed ball seq, in order,
 * and reports per-client latency (server createdAt -> client receipt).
 */
import WebSocket from "ws";

const API = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");
const WS_URL = process.argv[2] ?? "ws://localhost:4000/ws";
const CLIENTS = Number(process.argv[3] ?? 50);
const SECONDS = Number(process.argv[4] ?? 15);

function connect(since) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}?matchId=demo&since=${since}`);
    ws.on("open", () => resolve(ws));
    ws.on("error", reject);
    setTimeout(() => reject(new Error("connect timeout")), 8000);
  });
}

const start = Date.now();
// Baseline: only events committed after this seq count as "live" latency.
let cursor = 0;
let LIVE_AFTER = 0;
for (let i = 0; i < 20; i++) {
  const page = await fetch(`${API}/api/matches/demo/balls?since=${cursor}`).then((r) => r.json());
  if (!page.balls.length) break;
  LIVE_AFTER = page.balls[page.balls.length - 1].seq;
  if (!page.nextSince) break;
  cursor = page.nextSince;
}
const clients = [];
for (let i = 0; i < CLIENTS; i++) {
  clients.push({ seqs: [], latencies: [], ws: null });
}

// Connect all clients (since=0 -> each replays full history then goes live).
await Promise.all(
  clients.map(async (c, i) => {
    c.ws = await connect(0);
    c.ws.on("message", (data) => {
      try {
        const m = JSON.parse(data.toString());
        if (m.type === "ball" && m.createdAt) {
          c.seqs.push(m.seq);
          // Only count latency for events created within the test window
          // (i.e. live deliveries, not replayed history).
          if (m.seq > LIVE_AFTER) {
            c.latencies.push(Date.now() - new Date(m.createdAt).getTime());
          }
        }
      } catch {}
    });
  })
);
console.log(`connected ${CLIENTS} clients in ${Date.now() - start}ms`);

await new Promise((r) => setTimeout(r, SECONDS * 1000));

// Union of all seqs seen = committed events during window.
const allSeqs = new Set();
for (const c of clients) for (const s of c.seqs) allSeqs.add(s);
const sorted = [...allSeqs].sort((a, b) => a - b);

let failures = 0;
for (const [i, c] of clients.entries()) {
  const seen = new Set(c.seqs);
  const missing = sorted.filter((s) => !seen.has(s));
  // order check
  let ordered = true;
  for (let j = 1; j < c.seqs.length; j++) if (c.seqs[j] <= c.seqs[j - 1]) ordered = false;
  if (missing.length || !ordered) {
    failures++;
    console.log(`client ${i}: MISSING ${missing.length} seqs, ordered=${ordered}`);
  }
}

const lat = clients.flatMap((c) => c.latencies).sort((a, b) => a - b);
const pct = (p) => lat[Math.floor((lat.length - 1) * p)] ?? 0;
console.log(`events observed: ${sorted.length} (seq ${sorted[0]}..${sorted[sorted.length - 1]})`);
console.log(`clients with gaps: ${failures}/${CLIENTS}`);
console.log(`latency ms — p50=${pct(0.5)} p95=${pct(0.95)} p99=${pct(0.99)} max=${lat[lat.length - 1] ?? 0}`);

for (const c of clients) c.ws.close();
process.exit(failures === 0 ? 0 : 1);
