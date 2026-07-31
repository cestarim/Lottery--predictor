import { Worker } from "node:worker_threads";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatasetState } from "./types";
import type { PredictionResult } from "@workspace/api-zod";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// build.mjs compiles src/lib/lottery/predictWorker.ts to a fixed sibling
// file, dist/predictWorker.mjs, next to dist/index.mjs — Worker() needs a
// real file on disk, it can't be handed the bundled function directly.
const WORKER_PATH = path.join(currentDir, "predictWorker.mjs");

interface WorkerOutput {
  ok: boolean;
  result?: PredictionResult;
  error?: string;
}

/**
 * Runs the CPU-heavy lottery prediction pipeline (boosting x3, RL, composite
 * RL, ensemble — all with backtesting) on a worker_thread instead of inline
 * in the request handler.
 *
 * Previously runFullPrediction() ran synchronously on Express's single
 * thread, so a single /predict/run call froze the whole server — no other
 * request (not even a health check) could be served until it finished.
 * This moves the computation to a separate thread; the main thread just
 * awaits the result and responds exactly as before, so the route's request/
 * response contract (and the frontend calling it) doesn't change at all.
 */
export function runPredictionInWorker(
  dataset: DatasetState,
  backtestSplit: number,
  episodes: number,
): Promise<PredictionResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_PATH, {
      workerData: { dataset, backtestSplit, episodes },
    });

    let settled = false;

    worker.once("message", (msg: WorkerOutput) => {
      settled = true;
      if (msg.ok && msg.result) {
        resolve(msg.result);
      } else {
        reject(new Error(msg.error ?? "Prediction worker failed with an unknown error."));
      }
      void worker.terminate();
    });

    worker.once("error", (err) => {
      settled = true;
      reject(err);
    });

    worker.once("exit", (code) => {
      if (!settled && code !== 0) {
        reject(new Error(`Prediction worker stopped with exit code ${code}`));
      }
    });
  });
}
