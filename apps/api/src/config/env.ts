import "dotenv/config";

function str(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  return v === "true" || v === "1";
}

export const env = {
  nodeEnv: str("NODE_ENV", "development"),
  port: num("PORT", 4000),
  webOrigin: str("WEB_ORIGIN", "http://localhost:5173"),
  databaseUrl: str("DATABASE_URL", ""),
  jwtSecret: str("JWT_SECRET", "dev-only-secret-change-me"),
  jwtExpiresIn: str("JWT_EXPIRES_IN", "1d"),
  geminiApiKey: str("GEMINI_API_KEY", ""),
  aiProvider: str("AI_PROVIDER", "mock"),
  redisUrl: str("REDIS_URL", ""),
  simulatorEnabled: bool("SIMULATOR_ENABLED", true),
  simulatorIntervalMs: num("SIMULATOR_INTERVAL_MS", 3000),
  adminEmail: str("ADMIN_EMAIL", "admin@example.com").toLowerCase(),
  adminPassword: str("ADMIN_PASSWORD", "change-this-before-seeding"),
  deterministicSim: bool("DETERMINISTIC_SIM", false),
  demoOversPerInnings: num("DEMO_OVERS_PER_INNINGS", 10),
};
