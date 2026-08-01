import { eq } from "drizzle-orm";
import type { DatasetState } from "./types";
import {
  generateSampleDraws,
  SAMPLE_MAX_NUMBER,
  SAMPLE_MAX_STRONG,
  SAMPLE_NUMBERS_PER_DRAW,
  SAMPLE_NUMBER_OF_STARS,
} from "./sampleData";
import type { PredictionResult } from "@workspace/api-zod";
import { logger } from "../logger";

function defaultDataset(): DatasetState {
  return {
    draws: generateSampleDraws(),
    maxNumber: SAMPLE_MAX_NUMBER,
    maxStrongNumber: SAMPLE_MAX_STRONG,
    numbersPerDraw: SAMPLE_NUMBERS_PER_DRAW,
    numberOfStars: SAMPLE_NUMBER_OF_STARS,
    source: "sample",
  };
}

interface SessionState {
  dataset: DatasetState;
  latestPrediction: PredictionResult | null;
}

/**
 * Every dataset/prediction is scoped to a session id (see
 * middlewares/session.ts) instead of living in a single shared module-level
 * variable — previously every visitor to the app read and overwrote the
 * SAME dataset, and everything vanished on every server restart.
 *
 * This in-memory Map is a read cache in front of Postgres, not the source
 * of truth — persistSession() always writes through to the db (when one is
 * configured) before returning.
 */
const cache = new Map<string, SessionState>();

let dbModule: typeof import("@workspace/db") | null | undefined;

/**
 * Lazily (and defensively) load @workspace/db. If DATABASE_URL isn't set —
 * e.g. this Repl hasn't had a Postgres database provisioned yet — fall back
 * to memory-only mode: sessions still get separate datasets from each
 * other, they just won't survive a server restart. Once a database is
 * provisioned and DATABASE_URL is set, run `pnpm --filter @workspace/db
 * push` to create the lottery_sessions table, then restart the server.
 */
async function getDb(): Promise<typeof import("@workspace/db") | null> {
  if (dbModule !== undefined) return dbModule;

  if (!process.env["DATABASE_URL"]) {
    logger.warn(
      "DATABASE_URL not set — lottery datasets/predictions will only live in memory " +
        "and will NOT survive a server restart. Provision a Postgres database to persist them.",
    );
    dbModule = null;
    return dbModule;
  }

  try {
    dbModule = await import("@workspace/db");
  } catch (err) {
    logger.error({ err }, "Failed to load @workspace/db — falling back to in-memory storage.");
    dbModule = null;
  }
  return dbModule;
}

async function readSession(sessionId: string): Promise<SessionState> {
  const cached = cache.get(sessionId);
  if (cached) return cached;

  const mod = await getDb();
  if (mod) {
    try {
      const rows = await mod.db
        .select()
        .from(mod.lotterySessionsTable)
        .where(eq(mod.lotterySessionsTable.sessionId, sessionId))
        .limit(1);
      const row = rows[0];
      if (row) {
        const state: SessionState = {
          dataset: row.dataset as DatasetState,
          latestPrediction: (row.latestPrediction as PredictionResult | null) ?? null,
        };
        cache.set(sessionId, state);
        return state;
      }
    } catch (err) {
      logger.error({ err }, "Failed reading lottery session from db — using a fresh dataset.");
    }
  }

  const fresh: SessionState = { dataset: defaultDataset(), latestPrediction: null };
  cache.set(sessionId, fresh);
  return fresh;
}

async function persistSession(sessionId: string, state: SessionState): Promise<void> {
  cache.set(sessionId, state);

  const mod = await getDb();
  if (!mod) return;

  try {
    await mod.db
      .insert(mod.lotterySessionsTable)
      .values({
        sessionId,
        dataset: state.dataset,
        latestPrediction: state.latestPrediction,
      })
      .onConflictDoUpdate({
        target: mod.lotterySessionsTable.sessionId,
        set: {
          dataset: state.dataset,
          latestPrediction: state.latestPrediction,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    logger.error({ err }, "Failed persisting lottery session to db — kept in memory only for now.");
  }
}

export async function getDataset(sessionId: string): Promise<DatasetState> {
  const state = await readSession(sessionId);
  return state.dataset;
}

export async function setDataset(sessionId: string, next: DatasetState): Promise<void> {
  await persistSession(sessionId, { dataset: next, latestPrediction: null });
}

export async function resetDataset(sessionId: string): Promise<DatasetState> {
  const fresh = defaultDataset();
  await persistSession(sessionId, { dataset: fresh, latestPrediction: null });
  return fresh;
}

export async function getLatestPrediction(sessionId: string): Promise<PredictionResult | null> {
  const state = await readSession(sessionId);
  return state.latestPrediction;
}

export async function setLatestPrediction(
  sessionId: string,
  result: PredictionResult,
): Promise<void> {
  const state = await readSession(sessionId);
  await persistSession(sessionId, { dataset: state.dataset, latestPrediction: result });
}
