import { parentPort, workerData } from "node:worker_threads";
import { runFullPrediction } from "./predictor";
import type { DatasetState } from "./types";
import type { PredictionResult } from "@workspace/api-zod";

interface WorkerInput {
  dataset: DatasetState;
  backtestSplit: number;
  episodes: number;
}

interface WorkerOutput {
  ok: boolean;
  result?: PredictionResult;
  error?: string;
}

if (!parentPort) {
  throw new Error("predictWorker.ts must be run inside a worker_thread, not imported directly.");
}

try {
  const { dataset, backtestSplit, episodes } = workerData as WorkerInput;
  const result = runFullPrediction(dataset, backtestSplit, episodes);
  const message: WorkerOutput = { ok: true, result };
  parentPort.postMessage(message);
} catch (err) {
  const message: WorkerOutput = {
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  };
  parentPort.postMessage(message);
}
