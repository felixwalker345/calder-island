/** Chi-square critical values at p = 0.001 (tests are seeded, so this guards against real bias, not noise). */
export const CHI2_CRIT_001: Record<number, number> = { 1: 10.83, 2: 13.82, 3: 16.27 };

export function chiSquare(observed: number[], expectedRatio: number[]): number {
  const n = observed.reduce((a, b) => a + b, 0);
  const total = expectedRatio.reduce((a, b) => a + b, 0);
  return observed.reduce((chi, o, i) => {
    const e = (expectedRatio[i] / total) * n;
    return chi + (o - e) ** 2 / e;
  }, 0);
}

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function variance(xs: number[]): number {
  const m = mean(xs);
  return xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1);
}
