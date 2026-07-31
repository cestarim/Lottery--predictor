import type { NextFunction, Request, Response } from "express";

interface Bucket {
  count: number;
  windowStart: number;
}

/**
 * Minimal in-memory fixed-window rate limiter, keyed by IP.
 *
 * POST /predict/run had no protection at all behind a wide-open CORS
 * policy, which made it an easy target: it's by far the most expensive
 * route in the app (previously it also blocked the whole event loop —
 * see runPredictionInWorker.ts — making a handful of concurrent requests
 * enough to freeze the server for every user).
 *
 * Not distributed — counts live in process memory, fine for a single
 * instance. If this ever runs as multiple processes/instances behind a
 * load balancer, move the counters to a shared store (Redis, or the
 * Postgres db already in this monorepo's lib/db).
 */
export function rateLimiter(options: { windowMs: number; max: number }) {
  const buckets = new Map<string, Bucket>();

  return function rateLimiterMiddleware(req: Request, res: Response, next: NextFunction): void {
    const key = req.ip ?? "unknown";
    const now = Date.now();
    const bucket = buckets.get(key);

    if (!bucket || now - bucket.windowStart >= options.windowMs) {
      buckets.set(key, { count: 1, windowStart: now });
      next();
      return;
    }

    if (bucket.count >= options.max) {
      const retryAfterSeconds = Math.ceil((options.windowMs - (now - bucket.windowStart)) / 1000);
      res.setHeader("Retry-After", retryAfterSeconds.toString());
      res.status(429).json({
        error: `Too many requests. Try again in ${retryAfterSeconds}s.`,
      });
      return;
    }

    bucket.count += 1;
    next();
  };
}
