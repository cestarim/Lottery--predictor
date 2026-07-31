export interface DrawRecord {
  drawNumber: number;
  date: string;
  numbers: number[];
  strongNumber?: number | null;
}

export interface DatasetState {
  draws: DrawRecord[];
  maxNumber: number;
  maxStrongNumber: number;
  numbersPerDraw: number;
  numberOfStars: number;
  source: "sample" | "uploaded";
}

export interface NumberFeatures {
  number: number;
  freqSoFar: number;
  gapSinceLast: number;
  movingAvg10: number;
  movingAvg25: number;
  parity: number;
  lastDigitBucket: number;
}

export const FEATURE_NAMES = [
  "freqSoFar",
  "gapSinceLast",
  "movingAvg10",
  "movingAvg25",
  "parity",
  "lastDigitBucket",
] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];
