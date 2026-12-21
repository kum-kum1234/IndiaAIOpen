import type { NextFunction, Request, Response } from "express";
import { tooMany } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

/**
 * Simple in-memory sliding-window rate limiter.
 * Suitable for the single-instance MVP. For multi-instance deployments,
 * replace with a Redis-backed limiter (see docs/OPERATIONS.md).
 */
export function rateLimit(opts: {
  windowMs: number;
  max: number;
  keyFn?: (req: Request) => string;
}) {
  const hits = new Map<string, number[]>();
  const { windowMs, max, keyFn } = opts;

  // Periodic cleanup to bound memory.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, arr] of hits) {
      const kept = arr.filter((t) => now - t < windowMs);
      if (kept.length === 0) hits.delete(k);
      else hits.set(k, kept);
    }
  }, Math.max(windowMs, 60_000));
  sweep.unref?.();

  return (req: Request, _res: Response, next: NextFunction) => {
    const key = keyFn ? keyFn(req) : req.ip ?? "unknown";
    const now = Date.now();
    const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      logger.warn("rate_limited", { key, path: req.path });
      const retryAfter = Math.ceil((arr[0] + windowMs - now) / 1000);
      _res.setHeader("Retry-After", String(Math.max(1, retryAfter)));
      return next(tooMany("Too many requests, please slow down", "rate_limited"));
    }
    arr.push(now);
    hits.set(key, arr);
    next();
  };
}
