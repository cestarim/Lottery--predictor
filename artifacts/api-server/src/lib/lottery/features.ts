import type { DrawRecord, NumberFeatures } from "./types";

/**
 * Compute the feature vector for every number 1..maxNumber at EVERY index
 * 0..draws.length in a single incremental pass over the dataset.
 *
 * result[i] is equivalent to the old computeFeaturesAt(draws, i, maxNumber):
 * features derived only from draws[0..i-1] (exclusive), so it's safe to use
 * as training/backtest input for predicting draws[i] without leaking the
 * future.
 *
 * Why this exists: the old computeFeaturesAt rescanned the full history
 * (`draws.slice(0, uptoIndex)` + `forEach`) on every single call. Called
 * once per backtest index, per model, per training sample, per RL episode,
 * that rescan turned the pipeline into O(n^2) or worse. This version walks
 * the dataset once, maintaining running counters and two small sliding
 * windows (10 and 25 draws), so building the full features table is O(n).
 *
 * Call this ONCE per prediction run and reuse the result everywhere
 * (boosting sample-building, RL training loops, backtests) instead of
 * calling computeFeaturesAt in a loop.
 */
export function computeAllFeatures(
  draws: DrawRecord[],
  maxNumber: number,
): NumberFeatures[][] {
  const result: NumberFeatures[][] = new Array(draws.length + 1);

  const lastSeenAt = new Map<number, number>();
  const countAll = new Map<number, number>();
  const countLast10 = new Map<number, number>();
  const countLast25 = new Map<number, number>();
  // Sliding windows of the last <=10 / <=25 draws' number lists, so we can
  // decrement counts for the draw that falls out of the window in O(numbersPerDraw)
  // instead of recounting the whole window from scratch.
  const window10: number[][] = [];
  const window25: number[][] = [];

  for (let i = 0; i <= draws.length; i++) {
    const totalPast = i;
    const w10 = Math.min(10, totalPast);
    const w25 = Math.min(25, totalPast);

    const features: NumberFeatures[] = new Array(maxNumber);
    for (let n = 1; n <= maxNumber; n++) {
      const seenIdx = lastSeenAt.get(n);
      const gap = seenIdx === undefined ? totalPast + 1 : totalPast - 1 - seenIdx;
      features[n - 1] = {
        number: n,
        freqSoFar: totalPast > 0 ? (countAll.get(n) ?? 0) / totalPast : 0,
        gapSinceLast: gap,
        movingAvg10: w10 > 0 ? (countLast10.get(n) ?? 0) / w10 : 0,
        movingAvg25: w25 > 0 ? (countLast25.get(n) ?? 0) / w25 : 0,
        parity: n % 2,
        lastDigitBucket: n % 10,
      };
    }
    result[i] = features;

    // Fold draws[i] into the running state for the next iteration (i+1).
    if (i < draws.length) {
      const draw = draws[i];
      for (const n of draw.numbers) {
        countAll.set(n, (countAll.get(n) ?? 0) + 1);
        lastSeenAt.set(n, i);
        countLast10.set(n, (countLast10.get(n) ?? 0) + 1);
        countLast25.set(n, (countLast25.get(n) ?? 0) + 1);
      }
      window10.push(draw.numbers);
      window25.push(draw.numbers);
      if (window10.length > 10) {
        for (const n of window10.shift()!) {
          countLast10.set(n, (countLast10.get(n) ?? 0) - 1);
        }
      }
      if (window25.length > 25) {
        for (const n of window25.shift()!) {
          countLast25.set(n, (countLast25.get(n) ?? 0) - 1);
        }
      }
    }
  }

  return result;
}

/**
 * Single-index accessor kept only for call sites that need one isolated
 * snapshot (e.g. the /draws/summary route, called once per request).
 * Rescans the full history on every call — do NOT use this inside a loop
 * over many indices. Use computeAllFeatures() once and index into the
 * result for anything backtest/training related.
 */
export function computeFeaturesAt(
  draws: DrawRecord[],
  uptoIndex: number,
  maxNumber: number,
): NumberFeatures[] {
  const history = draws.slice(0, uptoIndex);
  const totalPast = history.length;

  const lastSeenAt = new Map<number, number>();
  const countAll = new Map<number, number>();
  const countLast10 = new Map<number, number>();
  const countLast25 = new Map<number, number>();

  history.forEach((draw, idx) => {
    for (const n of draw.numbers) {
      countAll.set(n, (countAll.get(n) ?? 0) + 1);
      lastSeenAt.set(n, idx);
      if (idx >= totalPast - 10) {
        countLast10.set(n, (countLast10.get(n) ?? 0) + 1);
      }
      if (idx >= totalPast - 25) {
        countLast25.set(n, (countLast25.get(n) ?? 0) + 1);
      }
    }
  });

  const window10 = Math.min(10, totalPast);
  const window25 = Math.min(25, totalPast);

  const features: NumberFeatures[] = [];
  for (let n = 1; n <= maxNumber; n++) {
    const seenIdx = lastSeenAt.get(n);
    const gap = seenIdx === undefined ? totalPast + 1 : totalPast - 1 - seenIdx;
    features.push({
      number: n,
      freqSoFar: totalPast > 0 ? (countAll.get(n) ?? 0) / totalPast : 0,
      gapSinceLast: gap,
      movingAvg10: window10 > 0 ? (countLast10.get(n) ?? 0) / window10 : 0,
      movingAvg25: window25 > 0 ? (countLast25.get(n) ?? 0) / window25 : 0,
      parity: n % 2,
      lastDigitBucket: n % 10,
    });
  }
  return features;
}

export function featureValue(f: NumberFeatures, name: string): number {
  return (f as unknown as Record<string, number>)[name];
}

export function drawHasNumber(draw: DrawRecord, number: number): boolean {
  return draw.numbers.includes(number);
}
