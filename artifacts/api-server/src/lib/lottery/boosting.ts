import { FEATURE_NAMES, type DrawRecord, type NumberFeatures } from "./types";
import { drawHasNumber, featureValue } from "./features";

interface Sample {
  features: NumberFeatures;
  label: number; // 1 if the number appeared in the target draw, else 0
}

interface Stump {
  feature: string;
  threshold: number;
  leftValue: number;
  rightValue: number;
  weight: number;
}

export type BoostingVariant = "gradient" | "adaboost" | "xgboost";

export interface BoostingModelOutput {
  stumps: Stump[];
  featureImportance: Record<string, number>;
}

/**
 * @param featuresAll Precomputed via computeAllFeatures(draws, maxNumber) —
 *   featuresAll[i] is the feature vector for draws[i] using only draws[0..i-1].
 *   `draws` here is expected to be a prefix of the dataset that featuresAll
 *   was built from (e.g. the training slice), so indices line up directly.
 */
function buildTrainingSamples(
  draws: DrawRecord[],
  featuresAll: NumberFeatures[][],
): Sample[] {
  const samples: Sample[] = [];
  // Start after a short warmup so features are meaningful.
  const warmup = Math.min(5, Math.max(1, Math.floor(draws.length * 0.1)));
  for (let i = warmup; i < draws.length; i++) {
    const features = featuresAll[i];
    const target = draws[i];
    for (const f of features) {
      samples.push({ features: f, label: drawHasNumber(target, f.number) ? 1 : 0 });
    }
  }
  return samples;
}

/** Fit a single-feature decision stump to minimize weighted squared error against `target` residuals. */
function fitStump(
  samples: Sample[],
  target: number[],
  sampleWeights: number[],
  lambda: number,
): Stump {
  let best: Stump | null = null;
  let bestLoss = Infinity;

  for (const feature of FEATURE_NAMES) {
    const values = samples.map((s) => featureValue(s.features, feature));
    const sorted = Array.from(new Set(values)).sort((a, b) => a - b);
    if (sorted.length < 2) continue;

    // Try a handful of candidate thresholds (midpoints between unique values).
    const candidateCount = Math.min(12, sorted.length - 1);
    const step = Math.max(1, Math.floor((sorted.length - 1) / candidateCount));
    for (let i = 0; i < sorted.length - 1; i += step) {
      const threshold = (sorted[i] + sorted[i + 1]) / 2;

      let leftSumW = 0;
      let leftSumWT = 0;
      let rightSumW = 0;
      let rightSumWT = 0;

      for (let s = 0; s < samples.length; s++) {
        const v = values[s];
        const w = sampleWeights[s];
        const t = target[s];
        if (v <= threshold) {
          leftSumW += w;
          leftSumWT += w * t;
        } else {
          rightSumW += w;
          rightSumWT += w * t;
        }
      }

      // Ridge-regularized leaf values (regularization strength = lambda).
      const leftValue = leftSumW > 0 ? leftSumWT / (leftSumW + lambda) : 0;
      const rightValue = rightSumW > 0 ? rightSumWT / (rightSumW + lambda) : 0;

      let loss = 0;
      for (let s = 0; s < samples.length; s++) {
        const v = values[s];
        const w = sampleWeights[s];
        const t = target[s];
        const pred = v <= threshold ? leftValue : rightValue;
        loss += w * (t - pred) * (t - pred);
      }

      if (loss < bestLoss) {
        bestLoss = loss;
        best = { feature, threshold, leftValue, rightValue, weight: 1 };
      }
    }
  }

  if (!best) {
    // Degenerate fallback: constant predictor.
    const meanTarget =
      target.reduce((a, b) => a + b, 0) / Math.max(1, target.length);
    best = {
      feature: FEATURE_NAMES[0],
      threshold: 0,
      leftValue: meanTarget,
      rightValue: meanTarget,
      weight: 1,
    };
  }
  return best;
}

function stumpPredict(stump: Stump, f: NumberFeatures): number {
  const v = featureValue(f, stump.feature);
  return v <= stump.threshold ? stump.leftValue : stump.rightValue;
}

const ROUNDS = 25;

export function trainBoostingModel(
  draws: DrawRecord[],
  variant: BoostingVariant,
  featuresAll: NumberFeatures[][],
): BoostingModelOutput {
  const samples = buildTrainingSamples(draws, featuresAll);
  const n = samples.length;
  const labels = samples.map((s) => s.label);
  const stumps: Stump[] = [];
  const featureImportance: Record<string, number> = {};
  for (const f of FEATURE_NAMES) featureImportance[f] = 0;

  if (n === 0) {
    return { stumps, featureImportance };
  }

  if (variant === "adaboost") {
    // Classic AdaBoost.M1 with stump weak learners on {-1, +1} labels.
    const y = labels.map((l) => (l === 1 ? 1 : -1));
    let weights = new Array(n).fill(1 / n);

    for (let round = 0; round < ROUNDS; round++) {
      const stump = fitStump(samples, y, weights, 0.5);
      // Convert stump leaf regression outputs into a classifier sign.
      stump.leftValue = stump.leftValue >= 0 ? 1 : -1;
      stump.rightValue = stump.rightValue >= 0 ? 1 : -1;

      let err = 0;
      const predictions = samples.map((s) => stumpPredict(stump, s.features));
      for (let i = 0; i < n; i++) {
        if (predictions[i] !== y[i]) err += weights[i];
      }
      err = Math.min(Math.max(err, 1e-6), 1 - 1e-6);
      const alpha = 0.5 * Math.log((1 - err) / err);
      stump.weight = alpha;

      let normalizer = 0;
      weights = weights.map((w, i) => {
        const nw = w * Math.exp(-alpha * y[i] * predictions[i]);
        normalizer += nw;
        return nw;
      });
      weights = weights.map((w) => w / normalizer);

      stumps.push(stump);
      featureImportance[stump.feature] += Math.abs(alpha);
    }
  } else {
    // Gradient boosting (squared-error) with optional L2 regularization for the "xgboost" variant.
    const lambda = variant === "xgboost" ? 1.5 : 0.05;
    const learningRate = variant === "xgboost" ? 0.15 : 0.25;
    let predictions = new Array(n).fill(
      labels.reduce((a, b) => a + b, 0) / n,
    );
    const uniformWeights = new Array(n).fill(1);

    for (let round = 0; round < ROUNDS; round++) {
      const residuals = labels.map((l, i) => l - predictions[i]);
      const stump = fitStump(samples, residuals, uniformWeights, lambda);
      stump.leftValue *= learningRate;
      stump.rightValue *= learningRate;
      stump.weight = 1;

      let gain = 0;
      for (let i = 0; i < n; i++) {
        const update = stumpPredict(stump, samples[i].features);
        predictions[i] += update;
        gain += Math.abs(update * residuals[i]);
      }

      stumps.push(stump);
      featureImportance[stump.feature] += gain;
    }
  }

  const totalImportance =
    Object.values(featureImportance).reduce((a, b) => a + b, 0) || 1;
  for (const f of FEATURE_NAMES) {
    featureImportance[f] = featureImportance[f] / totalImportance;
  }

  return { stumps, featureImportance };
}

export function scoreWithBoostingModel(
  model: BoostingModelOutput,
  features: NumberFeatures[],
  variant: BoostingVariant,
): Map<number, number> {
  const scores = new Map<number, number>();
  for (const f of features) {
    let raw = 0;
    for (const stump of model.stumps) {
      raw += stump.weight * stumpPredict(stump, f);
    }
    // Squash AdaBoost's signed vote sum into a 0..1-ish comparable score.
    const score = variant === "adaboost" ? 1 / (1 + Math.exp(-raw)) : raw;
    scores.set(f.number, score);
  }
  return scores;
}
