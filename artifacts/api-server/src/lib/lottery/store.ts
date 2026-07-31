import type { DatasetState } from "./types";
import {
  generateSampleDraws,
  SAMPLE_MAX_NUMBER,
  SAMPLE_MAX_STRONG,
  SAMPLE_NUMBERS_PER_DRAW,
  SAMPLE_NUMBER_OF_STARS,
} from "./sampleData";
import type { PredictionResult } from "@workspace/api-zod";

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

let dataset: DatasetState = defaultDataset();
let latestPrediction: PredictionResult | null = null;

export function getDataset(): DatasetState {
  return dataset;
}

export function setDataset(next: DatasetState): void {
  dataset = next;
  latestPrediction = null;
}

export function resetDataset(): DatasetState {
  dataset = defaultDataset();
  latestPrediction = null;
  return dataset;
}

export function getLatestPrediction(): PredictionResult | null {
  return latestPrediction;
}

export function setLatestPrediction(result: PredictionResult): void {
  latestPrediction = result;
}
