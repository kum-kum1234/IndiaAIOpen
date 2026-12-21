import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { unauthorized, forbidden } from "../lib/errors.js";
import type { UserRole } from "@krikbuzz/shared";

export interface AuthedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthedUser;
    }
  }
}

export function signToken(user: AuthedUser): string {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    env.jwtSecret,
    {
      expiresIn: env.jwtExpiresIn,
      issuer: "krikbuzz",
      audience: "krikbuzz",
    } as jwt.SignOptions
  );
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw unauthorized();
    const token = header.slice(7);
    const payload = jwt.verify(token, env.jwtSecret, {
      issuer: "krikbuzz",
      audience: "krikbuzz",
    }) as jwt.JwtPayload;
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.disabledAt) throw unauthorized("Account unavailable");
    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role === "ADMIN" ? "admin" : "fan",
    };
    next();
  } catch (e) {
    if (e instanceof jwt.JsonWebTokenError || e instanceof jwt.TokenExpiredError) {
      next(unauthorized("Invalid or expired token"));
    } else next(e);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden("Insufficient role"));
    next();
  };
}
