import { pgTable, text, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * One row per browser session. Replaces the old module-level `let dataset`
 * / `let latestPrediction` in api-server's store.ts, which were shared by
 * every visitor and reset to nothing on every server restart.
 *
 * `dataset` and `latestPrediction` are stored as jsonb rather than modeled
 * as relational columns — they're produced/consumed as whole objects by
 * the prediction pipeline (DatasetState / PredictionResult in
 * @workspace/api-zod) and never queried field-by-field, so there's no
 * relational benefit to normalizing them, only migration overhead.
 */
export const lotterySessionsTable = pgTable("lottery_sessions", {
  sessionId: text("session_id").primaryKey(),
  dataset: jsonb("dataset").notNull(),
  latestPrediction: jsonb("latest_prediction"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertLotterySessionSchema = createInsertSchema(lotterySessionsTable).omit({
  updatedAt: true,
});
export type InsertLotterySession = z.infer<typeof insertLotterySessionSchema>;
export type LotterySession = typeof lotterySessionsTable.$inferSelect;
