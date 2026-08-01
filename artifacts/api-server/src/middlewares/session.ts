import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";

export const SESSION_COOKIE = "lottery_sid";
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

declare module "express-serve-static-core" {
  interface Request {
    sessionId: string;
  }
}

/**
 * Assigns every browser a stable session id (random UUID, httpOnly cookie)
 * so the uploaded dataset and prediction results are scoped per-session —
 * see store.ts — instead of shared globally across every visitor to the app.
 *
 * Requires `cookie-parser` mounted before this middleware (see app.ts) and
 * CORS configured with `credentials: true` + a specific origin (not `*`,
 * browsers reject wildcard + credentials) since the frontend and API may
 * run on different origins.
 *
 * `sameSite: "none"` + `secure: true` is required for the cookie to survive
 * a cross-site request at all; Replit deployments are served over HTTPS so
 * `secure` is always satisfiable.
 */
export function sessionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const existing = req.cookies?.[SESSION_COOKIE];
  if (typeof existing === "string" && existing.length > 0) {
    req.sessionId = existing;
    next();
    return;
  }

  const sid = randomUUID();
  res.cookie(SESSION_COOKIE, sid, {
    httpOnly: true,
    sameSite: "none",
    secure: true,
    maxAge: ONE_YEAR_MS,
  });
  req.sessionId = sid;
  next();
}
