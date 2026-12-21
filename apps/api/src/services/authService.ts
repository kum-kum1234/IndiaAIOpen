import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { signToken } from "../middleware/auth.js";
import { badRequest, conflict, unauthorized } from "../lib/errors.js";
import type { AuthedUser } from "../middleware/auth.js";
import type { UserRole } from "@krikbuzz/shared";
import { MIN_PASSWORD_LENGTH } from "@krikbuzz/shared";

function toPublic(user: {
  id: string;
  email: string;
  name: string;
  role: "FAN" | "ADMIN";
}): AuthedUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: (user.role === "ADMIN" ? "admin" : "fan") as UserRole,
  };
}

export async function signup(email: string, password: string, name: string) {
  const normalized = email.trim().toLowerCase();
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw badRequest(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`, "weak_password");
  }
  const existing = await prisma.user.findUnique({ where: { email: normalized } });
  if (existing) throw conflict("An account with this email already exists", "email_taken");

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { email: normalized, name: name.trim(), passwordHash, role: "FAN" },
  });
  const pub = toPublic(user);
  return { token: signToken(pub), user: pub };
}

export async function login(email: string, password: string) {
  const normalized = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalized } });
  if (!user || user.disabledAt) throw unauthorized("Invalid email or password");
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw unauthorized("Invalid email or password");
  const pub = toPublic(user);
  return { token: signToken(pub), user: pub };
}

export async function getProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, createdAt: true },
  });
  if (!user) throw unauthorized();
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role === "ADMIN" ? "admin" : "fan",
    createdAt: user.createdAt,
  };
}
