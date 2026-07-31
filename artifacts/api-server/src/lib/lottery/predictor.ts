import type { DatasetState, DrawRecord, NumberFeatures } from "./types";
import { computeAllFeatures } from "./features";
import {
  trainBoostingModel,
  scoreWithBoostingModel,
  type BoostingVariant,
  type BoostingModelOutput,
} from "./boosting";
import { trainRLAgent, scoreWithRLAgent, trainCompositeRLAgent, scoreWithCompositeRLAgent } from "./rlAgent";
import { combineEnsemble, topN, type WeightedModel } from "./ensemble";
import type {
  ModelResult,
  RLAgentResult,
  EnsembleResult,
  PredictionResult,
  NumberScore,
} from "@workspace/api-zod";

interface BacktestOutcome {
  hitRate: number;
  avgMatches: number;
}

/**
 * Backtest against a precomputed scores-per-index table instead of a
 * scoring callback. Every model below now scores all indices ONCE up
 * front (scoreAllIndices), so backtesting is a cheap array lookup rather
 * than re-running the model's scoring function per test index.
 */
function backtestModel(
  draws: DrawRecord[],
  trainCount: number,
  numbersPerDraw: number,
  scoresAll: Map<number, number>[],
): BacktestOutcome {
  const testDraws = draws.slice(trainCount);
  if (testDraws.length === 0) return { hitRate: 0, avgMatches: 0 };

  let totalMatches = 0;
  for (let i = 0; i < testDraws.length; i++) {
    const drawIndex = trainCount + i;
    const predicted = topN(scoresAll[drawIndex], numbersPerDraw);
    const actual = testDraws[i];
    const matches = predicted.filter((n) => actual.numbers.includes(n)).length;
    totalMatches += matches;
  }

  const avgMatches = totalMatches / testDraws.length;
  const hitRate = avgMatches / numbersPerDraw;
  return { hitRate, avgMatches };
}

function toScoreList(scores: Map<number, number>): NumberScore[] {
  return Array.from(scores.entries())
    .map(([number, score]) => ({ number, score }))
    .sort((a, b) => b.score - a.score);
}

function scoreAllIndices(
  model: BoostingModelOutput,
  variant: BoostingVariant,
  featuresAll: NumberFeatures[][],
): Map<number, number>[] {
  return featuresAll.map((features) => scoreWithBoostingModel(model, features, variant));
}

export function runFullPrediction(
  dataset: DatasetState,
  backtestSplit: number,
  episodes: number,
): PredictionResult {
  const { draws, maxNumber, numbersPerDraw, maxStrongNumber, numberOfStars } = dataset;
  const trainCount = Math.max(
    Math.floor(draws.length * 0.5),
    Math.floor(draws.length * (1 - backtestSplit)),
  );
  const trainDraws = draws.slice(0, trainCount);
  const testCount = draws.length - trainCount;
  const latestFeaturesIndex = draws.length;

  // Compute every number's feature vector for every index ONCE. Every model
  // below (boosting x3, RL, composite RL, ensemble) reuses this instead of
  // rescanning the draw history from scratch on every call — this is the
  // single biggest win, since it used to happen inside every RL episode too.
  const featuresAll = computeAllFeatures(draws, maxNumber);

  // ---- Boosting models ----
  const gbModel = trainBoostingModel(trainDraws, "gradient", featuresAll);
  const adaModel = trainBoostingModel(trainDraws, "adaboost", featuresAll);
  const xgbModel = trainBoostingModel(trainDraws, "xgboost", featuresAll);

  // Score every index once per model, instead of re-scoring inside every
  // backtest that needs boosting output (composite RL, ensemble both used to
  // re-run scoreWithBoostingModel per index on top of this).
  const gbScoresAll = scoreAllIndices(gbModel, "gradient", featuresAll);
  const adaScoresAll = scoreAllIndices(adaModel, "adaboost", featuresAll);
  const xgbScoresAll = scoreAllIndices(xgbModel, "xgboost", featuresAll);

  const gbBacktest = backtestModel(draws, trainCount, numbersPerDraw, gbScoresAll);
  const adaBacktest = backtestModel(draws, trainCount, numbersPerDraw, adaScoresAll);
  const xgbBacktest = backtestModel(draws, trainCount, numbersPerDraw, xgbScoresAll);

  const gbLiveScores = gbScoresAll[latestFeaturesIndex];
  const adaLiveScores = adaScoresAll[latestFeaturesIndex];
  const xgbLiveScores = xgbScoresAll[latestFeaturesIndex];

  // Pick N distinct random star numbers within [1..maxStrongNumber].
  const pickStars = (count: number): number[] => {
    if (maxStrongNumber <= 0) return [];
    const chosen = new Set<number>();
    while (chosen.size < Math.min(count, maxStrongNumber)) {
      chosen.add(1 + Math.floor(Math.random() * maxStrongNumber));
    }
    return Array.from(chosen).sort((a, b) => a - b);
  };

  const starsPerDraw = numberOfStars >= 2 ? 2 : numberOfStars === 1 ? 1 : 0;

  const gradientBoosting: ModelResult = {
    name: "Gradient Boosting",
    description:
      "Sequentially fits regression stumps to the residual error of appearance probability, gradually sharpening its estimate of which numbers are due.",
    predictedNumbers: topN(gbLiveScores, numbersPerDraw),
    predictedStrongNumber: starsPerDraw >= 1 ? (pickStars(1)[0] ?? null) : null,
    predictedStrongNumbers: pickStars(starsPerDraw),
    scores: toScoreList(gbLiveScores),
    backtestHitRate: gbBacktest.hitRate,
    backtestAvgMatches: gbBacktest.avgMatches,
    featureImportance: Object.entries(gbModel.featureImportance).map(([feature, importance]) => ({
      feature,
      importance,
    })),
  };

  const adaBoosting: ModelResult = {
    name: "AdaBoost",
    description:
      "Trains a chain of weak classifiers, reweighting misclassified draws after every round so the ensemble focuses on the hardest-to-predict numbers.",
    predictedNumbers: topN(adaLiveScores, numbersPerDraw),
    predictedStrongNumber: starsPerDraw >= 1 ? (pickStars(1)[0] ?? null) : null,
    predictedStrongNumbers: pickStars(starsPerDraw),
    scores: toScoreList(adaLiveScores),
    backtestHitRate: adaBacktest.hitRate,
    backtestAvgMatches: adaBacktest.avgMatches,
    featureImportance: Object.entries(adaModel.featureImportance).map(([feature, importance]) => ({
      feature,
      importance,
    })),
  };

  const xgBoosting: ModelResult = {
    name: "XGBoost-style",
    description:
      "Regularized gradient boosting with shrinkage and an L2 penalty on leaf weights, trading a bit of fit for a model that generalizes better to unseen draws.",
    predictedNumbers: topN(xgbLiveScores, numbersPerDraw),
    predictedStrongNumber: starsPerDraw >= 1 ? (pickStars(1)[0] ?? null) : null,
    predictedStrongNumbers: pickStars(starsPerDraw),
    scores: toScoreList(xgbLiveScores),
    backtestHitRate: xgbBacktest.hitRate,
    backtestAvgMatches: xgbBacktest.avgMatches,
    featureImportance: Object.entries(xgbModel.featureImportance).map(([feature, importance]) => ({
      feature,
      importance,
    })),
  };

  // ---- Boosting consensus for every index, shared by composite RL + ensemble ----
  const consensusAll: Map<number, number>[] = featuresAll.map((_, idx) => {
    const merged = new Map<number, number>();
    const gb = gbScoresAll[idx];
    const ada = adaScoresAll[idx];
    const xgb = xgbScoresAll[idx];
    for (let n = 1; n <= maxNumber; n++) {
      merged.set(n, ((gb.get(n) ?? 0) + (ada.get(n) ?? 0) + (xgb.get(n) ?? 0)) / 3);
    }
    return merged;
  });

  // ---- Plain RL agent (Q-learning) ----
  const rlTraining = trainRLAgent(trainDraws, maxNumber, episodes, featuresAll);
  const rlScoresAll = featuresAll.map((features) => scoreWithRLAgent(rlTraining.qTable, features));
  const rlBacktest = backtestModel(draws, trainCount, numbersPerDraw, rlScoresAll);
  const rlLiveScores = rlScoresAll[latestFeaturesIndex];

  const rlAgent: RLAgentResult = {
    name: "RL Agent (Q-learning)",
    description:
      "Agente Q-learning tabular que trata cada número como una decisión pick/skip, aprendiendo de señales de recompensa históricas (acierto vs. fallo) a lo largo de los episodios de entrenamiento.",
    predictedNumbers: topN(rlLiveScores, numbersPerDraw),
    predictedStrongNumber: starsPerDraw >= 1 ? (pickStars(1)[0] ?? null) : null,
    predictedStrongNumbers: pickStars(starsPerDraw),
    scores: toScoreList(rlLiveScores),
    backtestHitRate: rlBacktest.hitRate,
    backtestAvgMatches: rlBacktest.avgMatches,
    rewardCurve: rlTraining.rewardCurve,
    explorationRate: rlTraining.explorationRate,
  };

  // ---- Composite RL agent (RL + boosting consensus) ----
  const compositeTraining = trainCompositeRLAgent(
    trainDraws,
    maxNumber,
    episodes,
    featuresAll,
    consensusAll,
  );
  const compositeScoresAll = featuresAll.map((features, idx) =>
    scoreWithCompositeRLAgent(compositeTraining.qTable, features, consensusAll[idx]),
  );
  const compositeBacktest = backtestModel(draws, trainCount, numbersPerDraw, compositeScoresAll);
  const compositeLiveScores = compositeScoresAll[latestFeaturesIndex];

  const compositeRL: RLAgentResult = {
    name: "Composite RL (Q + Boosting)",
    description:
      "Agente Q-learning que incorpora el consenso de los 3 modelos boosting como señal de estado, aprendiendo cuándo confiar o anular las predicciones del ensemble clásico.",
    predictedNumbers: topN(compositeLiveScores, numbersPerDraw),
    predictedStrongNumber: starsPerDraw >= 1 ? (pickStars(1)[0] ?? null) : null,
    predictedStrongNumbers: pickStars(starsPerDraw),
    scores: toScoreList(compositeLiveScores),
    backtestHitRate: compositeBacktest.hitRate,
    backtestAvgMatches: compositeBacktest.avgMatches,
    rewardCurve: compositeTraining.rewardCurve,
    explorationRate: compositeTraining.explorationRate,
  };

  // ---- Ensemble (5 models: 3 boosting + RL + Composite RL) ----
  const weightFromHitRate = (hitRate: number) => Math.max(hitRate, 0.01);
  const weightedModels: WeightedModel[] = [
    { name: "Gradient Boosting", weight: weightFromHitRate(gbBacktest.hitRate), scores: gbLiveScores },
    { name: "AdaBoost", weight: weightFromHitRate(adaBacktest.hitRate), scores: adaLiveScores },
    { name: "XGBoost-style", weight: weightFromHitRate(xgbBacktest.hitRate), scores: xgbLiveScores },
    { name: "RL Agent (Q-learning)", weight: weightFromHitRate(rlBacktest.hitRate), scores: rlLiveScores },
    { name: "Composite RL", weight: weightFromHitRate(compositeBacktest.hitRate), scores: compositeLiveScores },
  ];
  const ensembleScores = combineEnsemble(weightedModels);

  const ensembleScoresAll = featuresAll.map((_, idx) => {
    const models: WeightedModel[] = [
      { name: "Gradient Boosting", weight: weightFromHitRate(gbBacktest.hitRate), scores: gbScoresAll[idx] },
      { name: "AdaBoost", weight: weightFromHitRate(adaBacktest.hitRate), scores: adaScoresAll[idx] },
      { name: "XGBoost-style", weight: weightFromHitRate(xgbBacktest.hitRate), scores: xgbScoresAll[idx] },
      { name: "RL Agent (Q-learning)", weight: weightFromHitRate(rlBacktest.hitRate), scores: rlScoresAll[idx] },
      { name: "Composite RL", weight: weightFromHitRate(compositeBacktest.hitRate), scores: compositeScoresAll[idx] },
    ];
    return combineEnsemble(models);
  });
  const ensembleBacktest = backtestModel(draws, trainCount, numbersPerDraw, ensembleScoresAll);

  const totalWeight = weightedModels.reduce((a, m) => a + m.weight, 0) || 1;
  const ensemble: EnsembleResult = {
    predictedNumbers: topN(ensembleScores, numbersPerDraw),
    predictedStrongNumber: starsPerDraw >= 1 ? (pickStars(1)[0] ?? null) : null,
    predictedStrongNumbers: pickStars(starsPerDraw),
    scores: toScoreList(ensembleScores),
    backtestHitRate: ensembleBacktest.hitRate,
    backtestAvgMatches: ensembleBacktest.avgMatches,
    modelWeights: weightedModels.map((m) => ({ model: m.name, weight: m.weight / totalWeight })),
  };

  return {
    generatedAt: new Date().toISOString(),
    totalDraws: draws.length,
    trainDraws: trainCount,
    testDraws: testCount,
    gradientBoosting,
    adaBoosting,
    xgBoosting,
    rlAgent,
    compositeRL,
    ensemble,
    modelComparison: [
      { model: "Gradient Boosting", hitRate: gbBacktest.hitRate, avgMatches: gbBacktest.avgMatches },
      { model: "AdaBoost", hitRate: adaBacktest.hitRate, avgMatches: adaBacktest.avgMatches },
      { model: "XGBoost-style", hitRate: xgbBacktest.hitRate, avgMatches: xgbBacktest.avgMatches },
      { model: "RL Agent (Q-learning)", hitRate: rlBacktest.hitRate, avgMatches: rlBacktest.avgMatches },
      { model: "Composite RL", hitRate: compositeBacktest.hitRate, avgMatches: compositeBacktest.avgMatches },
      { model: "Ensemble (5 modelos)", hitRate: ensembleBacktest.hitRate, avgMatches: ensembleBacktest.avgMatches },
    ],
  };
}
