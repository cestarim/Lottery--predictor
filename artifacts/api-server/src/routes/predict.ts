import { Router, type IRouter } from "express";
import { RunPredictionBody, RunPredictionResponse, GetLatestPredictionResponse } from "@workspace/api-zod";
import { getDataset, getLatestPrediction, setLatestPrediction } from "../lib/lottery/store";
import { runPredictionInWorker } from "../lib/lottery/runPredictionInWorker";
import { rateLimiter } from "../middlewares/rateLimiter";

const router: IRouter = Router();

// 5 runs/minuto/IP: generoso para uso normal, suficiente para frenar abuso
// del endpoint más caro de la API. Ajusta max/windowMs si hace falta.
const predictRunLimiter = rateLimiter({ windowMs: 60_000, max: 5 });

router.post("/predict/run", predictRunLimiter, async (req, res): Promise<void> => {
  const parsed = RunPredictionBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const dataset = await getDataset(req.sessionId);
  if (dataset.draws.length < 10) {
    res
      .status(400)
      .json({ error: "Need at least 10 historical draws before running a prediction." });
    return;
  }

  const backtestSplit = Math.min(0.4, Math.max(0.1, parsed.data.backtestSplit ?? 0.2));
  const episodes = Math.min(200, Math.max(5, parsed.data.episodes ?? 40));

  try {
    // Runs off the main thread — the server stays responsive to other
    // requests (and other sessions) while this trains. See
    // runPredictionInWorker.ts.
    const result = await runPredictionInWorker(dataset, backtestSplit, episodes);
    await setLatestPrediction(req.sessionId, result);

    req.log.info(
      { totalDraws: result.totalDraws, backtestSplit, episodes },
      "Ran lottery prediction across RL agent + 3 boosting models",
    );
    res.json(RunPredictionResponse.parse(result));
  } catch (err) {
    req.log.error({ err }, "Prediction worker failed");
    res.status(500).json({ error: "Prediction failed. Please try again." });
  }
});

router.get("/predict/latest", async (req, res): Promise<void> => {
  const latest = await getLatestPrediction(req.sessionId);
  if (!latest) {
    res.status(404).json({ error: "No prediction has been run yet for the active dataset." });
    return;
  }
  res.json(GetLatestPredictionResponse.parse(latest));
});

export default router;
