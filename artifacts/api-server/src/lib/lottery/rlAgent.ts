import type { DrawRecord, NumberFeatures } from "./types";
import { drawHasNumber } from "./features";

/** Discretize a number's feature vector into a small Q-table state key. */
function stateKey(f: NumberFeatures): string {
  const gapBucket =
    f.gapSinceLast <= 2 ? "g0" : f.gapSinceLast <= 5 ? "g1" : f.gapSinceLast <= 10 ? "g2" : "g3";
  const freqBucket =
    f.movingAvg10 === 0 ? "f0" : f.movingAvg10 < 0.15 ? "f1" : f.movingAvg10 < 0.3 ? "f2" : "f3";
  const parityBucket = f.parity === 0 ? "e" : "o";
  return `${gapBucket}|${freqBucket}|${parityBucket}`;
}

interface QEntry {
  pick: number;
  skip: number;
}

export interface RLTrainingResult {
  qTable: Map<string, QEntry>;
  rewardCurve: { episode: number; avgReward: number }[];
  explorationRate: number;
}

const ALPHA = 0.2; // learning rate
const GAMMA = 0.6; // discount factor
const PICK_REWARD_HIT = 1;
const PICK_REWARD_MISS = -0.3;
const SKIP_REWARD_CORRECT = 0.05;
const SKIP_REWARD_MISSED = -0.15;

/**
 * @param featuresAll Precomputed via computeAllFeatures(draws, maxNumber) —
 *   featuresAll[i] holds the features for draws[i] using only draws[0..i-1].
 *
 *   IMPORTANT: features don't change between training episodes — only the
 *   Q-table does. The previous version called computeFeaturesAt(draws, i, ...)
 *   (an O(i) full-history rescan) INSIDE the episode loop, so it recomputed
 *   the exact same features `episodes` times over (up to 200x). Passing the
 *   precomputed table in and indexing into it turns training from
 *   O(episodes * draws^2) into O(episodes * draws).
 */
export function trainRLAgent(
  draws: DrawRecord[],
  maxNumber: number,
  episodes: number,
  featuresAll: NumberFeatures[][],
): RLTrainingResult {
  const qTable = new Map<string, QEntry>();
  const rewardCurve: { episode: number; avgReward: number }[] = [];
  const warmup = Math.min(5, Math.max(1, Math.floor(draws.length * 0.1)));
  const startEpsilon = 0.9;
  const endEpsilon = 0.05;
  let epsilon = startEpsilon;

  const trainableDraws = Math.max(0, draws.length - warmup);
  if (trainableDraws === 0) {
    return { qTable, rewardCurve, explorationRate: endEpsilon };
  }

  for (let ep = 0; ep < episodes; ep++) {
    epsilon =
      startEpsilon - (startEpsilon - endEpsilon) * (ep / Math.max(1, episodes - 1));
    let totalReward = 0;
    let steps = 0;

    for (let i = warmup; i < draws.length; i++) {
      const features = featuresAll[i];
      const target = draws[i];
      const nextFeatures = i + 1 < draws.length ? featuresAll[i + 1] : null;

      for (const f of features) {
        const key = stateKey(f);
        if (!qTable.has(key)) qTable.set(key, { pick: 0, skip: 0 });
        const entry = qTable.get(key)!;

        const explore = Math.random() < epsilon;
        const action: "pick" | "skip" = explore
          ? Math.random() < 0.5
            ? "pick"
            : "skip"
          : entry.pick >= entry.skip
            ? "pick"
            : "skip";

        const hit = drawHasNumber(target, f.number);
        let reward: number;
        if (action === "pick") {
          reward = hit ? PICK_REWARD_HIT : PICK_REWARD_MISS;
        } else {
          reward = hit ? SKIP_REWARD_MISSED : SKIP_REWARD_CORRECT;
        }

        let nextMax = 0;
        if (nextFeatures) {
          // Features are stored at index (number - 1), so this is an O(1)
          // lookup instead of the previous nextFeatures.find(...) O(maxNumber) scan.
          const nf = nextFeatures[f.number - 1];
          if (nf) {
            const nkey = stateKey(nf);
            const nextEntry = qTable.get(nkey);
            if (nextEntry) nextMax = Math.max(nextEntry.pick, nextEntry.skip);
          }
        }

        const current = entry[action];
        entry[action] = current + ALPHA * (reward + GAMMA * nextMax - current);

        totalReward += reward;
        steps += 1;
      }
    }

    rewardCurve.push({ episode: ep + 1, avgReward: steps > 0 ? totalReward / steps : 0 });
  }

  return { qTable, rewardCurve, explorationRate: endEpsilon };
}

export function scoreWithRLAgent(
  qTable: Map<string, QEntry>,
  features: NumberFeatures[],
): Map<number, number> {
  const scores = new Map<number, number>();
  for (const f of features) {
    const key = stateKey(f);
    const entry = qTable.get(key);
    const score = entry ? entry.pick - entry.skip : 0;
    scores.set(f.number, score);
  }
  return scores;
}

// ---------------------------------------------------------------------------
// Composite RL Agent — Q-learning that uses boosting model consensus as state
// ---------------------------------------------------------------------------

/** Rank-based bucket (0-3) for a number's boosting consensus score within a draw. */
function boostingBucket(score: number, min: number, max: number): string {
  if (max === min) return "c1";
  const t = (score - min) / (max - min);
  return t < 0.25 ? "c0" : t < 0.5 ? "c1" : t < 0.75 ? "c2" : "c3";
}

function compositeStateKey(f: NumberFeatures, boostBucket: string): string {
  const gapBucket =
    f.gapSinceLast <= 2 ? "g0" : f.gapSinceLast <= 5 ? "g1" : f.gapSinceLast <= 10 ? "g2" : "g3";
  const freqBucket =
    f.movingAvg10 === 0 ? "f0" : f.movingAvg10 < 0.15 ? "f1" : f.movingAvg10 < 0.3 ? "f2" : "f3";
  return `${boostBucket}|${gapBucket}|${freqBucket}`;
}

/**
 * Train a Composite RL Agent that combines Q-learning with boosting model signals.
 * The state includes a bucket for the boosting consensus score of each number,
 * letting the RL agent learn when to trust or override the boosting models.
 *
 * @param featuresAll Same precomputed table as trainRLAgent.
 * @param consensusAll Precomputed by the caller (predictor.ts) from the SAME
 *   gb/ada/xgb score tables used elsewhere in the pipeline — consensusAll[i]
 *   is the merged boosting score per number for draws[i]. Previously this
 *   function re-ran all 3 boosting models over every index itself, duplicating
 *   work already done in predictor.ts. Now it just reuses what's passed in.
 */
export function trainCompositeRLAgent(
  draws: DrawRecord[],
  maxNumber: number,
  episodes: number,
  featuresAll: NumberFeatures[][],
  consensusAll: Map<number, number>[],
): RLTrainingResult {
  const qTable = new Map<string, QEntry>();
  const rewardCurve: { episode: number; avgReward: number }[] = [];
  const warmup = Math.min(5, Math.max(1, Math.floor(draws.length * 0.1)));
  const startEpsilon = 0.9;
  const endEpsilon = 0.05;
  let epsilon = startEpsilon;

  const trainableDraws = Math.max(0, draws.length - warmup);
  if (trainableDraws === 0) {
    return { qTable, rewardCurve, explorationRate: endEpsilon };
  }

  for (let ep = 0; ep < episodes; ep++) {
    epsilon = startEpsilon - (startEpsilon - endEpsilon) * (ep / Math.max(1, episodes - 1));
    let totalReward = 0;
    let steps = 0;

    for (let i = warmup; i < draws.length; i++) {
      const features = featuresAll[i];
      const target = draws[i];
      const nextFeatures = i + 1 < draws.length ? featuresAll[i + 1] : null;

      const consensusScores = consensusAll[i];
      const cValues = Array.from(consensusScores.values());
      const cMin = Math.min(...cValues);
      const cMax = Math.max(...cValues);

      const nextConsensusScores = i + 1 < draws.length ? consensusAll[i + 1] : null;
      const nValues = nextConsensusScores ? Array.from(nextConsensusScores.values()) : [];
      const nMin = nValues.length ? Math.min(...nValues) : 0;
      const nMax = nValues.length ? Math.max(...nValues) : 0;

      for (const f of features) {
        const cScore = consensusScores.get(f.number) ?? 0;
        const key = compositeStateKey(f, boostingBucket(cScore, cMin, cMax));

        if (!qTable.has(key)) qTable.set(key, { pick: 0, skip: 0 });
        const entry = qTable.get(key)!;

        const explore = Math.random() < epsilon;
        const action: "pick" | "skip" = explore
          ? Math.random() < 0.5 ? "pick" : "skip"
          : entry.pick >= entry.skip ? "pick" : "skip";

        const hit = drawHasNumber(target, f.number);
        let reward: number;
        if (action === "pick") {
          reward = hit ? PICK_REWARD_HIT : PICK_REWARD_MISS;
        } else {
          reward = hit ? SKIP_REWARD_MISSED : SKIP_REWARD_CORRECT;
        }

        let nextMax = 0;
        if (nextFeatures && nextConsensusScores) {
          const nf = nextFeatures[f.number - 1];
          if (nf) {
            const nScore = nextConsensusScores.get(f.number) ?? 0;
            const nkey = compositeStateKey(nf, boostingBucket(nScore, nMin, nMax));
            const nextEntry = qTable.get(nkey);
            if (nextEntry) nextMax = Math.max(nextEntry.pick, nextEntry.skip);
          }
        }

        const current = entry[action];
        entry[action] = current + ALPHA * (reward + GAMMA * nextMax - current);

        totalReward += reward;
        steps += 1;
      }
    }

    rewardCurve.push({ episode: ep + 1, avgReward: steps > 0 ? totalReward / steps : 0 });
  }

  return { qTable, rewardCurve, explorationRate: endEpsilon };
}

/** Score numbers using the composite RL Q-table given live boosting consensus scores. */
export function scoreWithCompositeRLAgent(
  qTable: Map<string, QEntry>,
  features: NumberFeatures[],
  consensusScores: Map<number, number>,
): Map<number, number> {
  const cValues = Array.from(consensusScores.values());
  const cMin = cValues.length ? Math.min(...cValues) : 0;
  const cMax = cValues.length ? Math.max(...cValues) : 0;

  const scores = new Map<number, number>();
  for (const f of features) {
    const cScore = consensusScores.get(f.number) ?? 0;
    const key = compositeStateKey(f, boostingBucket(cScore, cMin, cMax));
    const entry = qTable.get(key);
    const score = entry ? entry.pick - entry.skip : 0;
    scores.set(f.number, score);
  }
  return scores;
}
