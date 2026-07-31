import type { DrawRecord } from "./types";

const MAX_NUMBER = 37;
const MAX_STRONG = 7;
const NUMBERS_PER_DRAW = 6;
const TOTAL_DRAWS = 180;

// Deterministic pseudo-random generator so the sample dataset is stable across restarts.
function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickUnique(rng: () => number, count: number, max: number): number[] {
  const chosen = new Set<number>();
  while (chosen.size < count) {
    const n = 1 + Math.floor(rng() * max);
    chosen.add(n);
  }
  return Array.from(chosen).sort((a, b) => a - b);
}

export function generateSampleDraws(): DrawRecord[] {
  const rng = mulberry32(20221129);
  const draws: DrawRecord[] = [];
  const startDate = new Date("2019-01-01T00:00:00Z");

  for (let i = 0; i < TOTAL_DRAWS; i++) {
    const date = new Date(startDate);
    date.setUTCDate(date.getUTCDate() + i * 3);
    draws.push({
      drawNumber: i + 1,
      date: date.toISOString().slice(0, 10),
      numbers: pickUnique(rng, NUMBERS_PER_DRAW, MAX_NUMBER),
      strongNumber: 1 + Math.floor(rng() * MAX_STRONG),
    });
  }

  return draws;
}

export const SAMPLE_MAX_NUMBER = MAX_NUMBER;
export const SAMPLE_MAX_STRONG = MAX_STRONG;
export const SAMPLE_NUMBERS_PER_DRAW = NUMBERS_PER_DRAW;
export const SAMPLE_NUMBER_OF_STARS = 1;
