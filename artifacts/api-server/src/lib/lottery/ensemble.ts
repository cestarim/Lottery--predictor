export interface WeightedModel {
  name: string;
  weight: number;
  scores: Map<number, number>;
}

function normalize(scores: Map<number, number>): Map<number, number> {
  const values = Array.from(scores.values());
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const normalized = new Map<number, number>();
  for (const [num, val] of scores) {
    normalized.set(num, range > 0 ? (val - min) / range : 0.5);
  }
  return normalized;
}

export function combineEnsemble(models: WeightedModel[]): Map<number, number> {
  const totalWeight = models.reduce((a, m) => a + m.weight, 0) || 1;
  const combined = new Map<number, number>();

  for (const model of models) {
    const normalized = normalize(model.scores);
    for (const [num, val] of normalized) {
      combined.set(num, (combined.get(num) ?? 0) + (val * model.weight) / totalWeight);
    }
  }

  return combined;
}

export function topN(scores: Map<number, number>, n: number): number[] {
  return Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([num]) => num)
    .sort((a, b) => a - b);
}
