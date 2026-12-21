import type { NextFunction, Request, Response } from "express";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }
  logger.error("unhandled_error", {
    path: req.path,
    method: req.method,
    error: err instanceof Error ? err.message : String(err),
  });
  res.status(500).json({ error: { code: "internal_error", message: "Internal server error" } });
}
