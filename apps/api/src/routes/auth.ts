import { Router } from "express";
import { z } from "zod";
import { validateBody } from "../middleware/validate.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { login, signup } from "../services/authService.js";

export const authRoutes = Router();

const signupSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(8).max(200),
  name: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(200),
});

authRoutes.post(
  "/signup",
  rateLimit({ windowMs: 60_000, max: 10 }),
  validateBody(signupSchema),
  async (req, res, next) => {
    try {
      const { email, password, name } = req.body;
      const result = await signup(email, password, name);
      res.status(201).json(result);
    } catch (e) {
      next(e);
    }
  }
);

authRoutes.post(
  "/login",
  rateLimit({ windowMs: 60_000, max: 20 }),
  validateBody(loginSchema),
  async (req, res, next) => {
    try {
      const { email, password } = req.body;
      const result = await login(email, password);
      res.json(result);
    } catch (e) {
      next(e);
    }
  }
);
