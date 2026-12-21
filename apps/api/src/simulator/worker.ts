import { randomUUID } from "crypto";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { recordDelivery } from "../services/matchService.js";

const LEASE_MS = 15_000;
const ownerId = `${process.pid}:${randomUUID()}`;
let timer: NodeJS.Timeout | null = null;
let ticking = false;
let leaseOk = false;

/**
 * Single-producer guard: a SimulatorLease row per match. Only the lease
 * holder generates deliveries. Lease is renewed each tick; expires quickly
 * so a crashed worker is replaced.
 */
async function ensureLease(matchId: string): Promise<boolean> {
  const lease = await prisma.simulatorLease.findUnique({ where: { matchId } });
  const now = new Date();
  if (!lease || lease.ownerId === ownerId || lease.leaseExpiresAt < now) {
    try {
      await prisma.simulatorLease.upsert({
        where: { matchId },
        create: { matchId, ownerId, leaseExpiresAt: new Date(now.getTime() + LEASE_MS) },
        update: { ownerId, leaseExpiresAt: new Date(now.getTime() + LEASE_MS) },
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function tick(matchId: string): Promise<boolean> {
  if (ticking) return false;
  ticking = true;
  try {
    if (!(await ensureLease(matchId))) return false;
    await recordDelivery(matchId);
    leaseOk = true;
    return true;
  } catch (e) {
    logger.error("simulator_tick_failed", { matchId, error: String(e) });
    return false;
  } finally {
    ticking = false;
  }
}

/** Admin-triggered single tick; safe — never creates a second loop. */
export async function simulateOnce(matchId: string) {
  const ok = await tick(matchId);
  if (!ok) throw new Error("Simulation tick failed or lease held by another worker");
}

export function startSimulator(matchId: string) {
  if (!env.simulatorEnabled || timer) return;
  const interval = Math.max(500, env.simulatorIntervalMs);
  timer = setInterval(() => {
    void tick(matchId);
  }, interval);
  timer.unref?.();
  logger.info("simulator_started", { matchId, intervalMs: interval });
}

export function stopSimulator() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function simulatorStatus() {
  return { enabled: env.simulatorEnabled, leaseOk, ownerId };
}
