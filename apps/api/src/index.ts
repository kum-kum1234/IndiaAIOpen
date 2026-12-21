import express from "express";
import cors from "cors";
import { createServer } from "http";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requireAuth } from "./middleware/auth.js";
import { authRoutes } from "./routes/auth.js";
import { matchRoutes } from "./routes/matches.js";
import { attachWebSocket } from "./websocket/server.js";
import { startSimulator } from "./simulator/worker.js";
import { seed } from "./seed.js";
import { getProfile } from "./services/authService.js";
import { getMyPredictions } from "./services/predictionService.js";
import { MATCH_DEMO_ID } from "@krikbuzz/shared";

const app = express();
const server = createServer(app);

app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.use(
  cors({
    origin: env.webOrigin.split(",").map((s) => s.trim()).filter(Boolean),
    credentials: false,
  })
);
app.use(express.json({ limit: "100kb" }));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api/matches", matchRoutes);

app.get("/api/me", requireAuth, async (req, res, next) => {
  try {
    const profile = await getProfile(req.user!.id);
    const predictions = await getMyPredictions(req.user!.id, MATCH_DEMO_ID);
    res.json({ user: profile, predictions });
  } catch (e) {
    next(e);
  }
});

app.use(errorHandler);

attachWebSocket(server);

async function main() {
  await prisma.$connect();
  await seed();
  startSimulator(MATCH_DEMO_ID);
  server.listen(env.port, () => {
    logger.info("api_started", { port: env.port, ws: `ws://localhost:${env.port}/ws` });
  });
}

main().catch((e) => {
  logger.error("startup_failed", { error: String(e) });
  process.exit(1);
});

async function shutdown() {
  logger.info("shutting_down");
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
