import type { NextFunction, Request, Response } from "express";
import type { ZodTypeAny } from "zod";
import { badRequest } from "../lib/errors.js";

export function validateBody(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(
        badRequest(
          result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          "validation_error"
        )
      );
    }
    req.body = result.data;
    next();
  };
}

export function validateQuery(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(
        badRequest(
          result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          "validation_error"
        )
      );
    }
    req.query = result.data as typeof req.query;
    next();
  };
}
