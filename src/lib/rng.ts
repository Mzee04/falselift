import { defaultRng, type Generator } from "@zukhruf/random";

/** NumPy `Generator.choice(..., p=)` : cumulative probabilities + searchsorted(side="right"). */
export function weightedChoice(
  rng: Generator,
  values: readonly string[],
  probs: readonly number[],
  size: number,
): string[] {
  const cdf = new Array<number>(probs.length);
  let sum = 0;
  for (let i = 0; i < probs.length; i++) {
    sum += probs[i];
    cdf[i] = sum;
  }
  const last = cdf[cdf.length - 1];
  for (let i = 0; i < cdf.length; i++) cdf[i] /= last;

  const draws = rng.random(size) as number[];
  const out = new Array<string>(size);
  for (let i = 0; i < size; i++) {
    const u = draws[i];
    let lo = 0;
    let hi = cdf.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] <= u) lo = mid + 1;
      else hi = mid;
    }
    const idx = lo >= values.length ? values.length - 1 : lo;
    out[i] = values[idx];
  }
  return out;
}

export function createRng(seed: number): Generator {
  return defaultRng(seed);
}

/** Standard normals via Box–Muller, consuming the provided generator. */
export function standardNormals(rng: Generator, count: number): number[] {
  const out: number[] = [];
  while (out.length < count) {
    const pair = rng.random(2) as number[];
    const u = Math.min(1 - Number.EPSILON, Math.max(Number.EPSILON, pair[0]));
    const v = pair[1];
    const radius = Math.sqrt(-2 * Math.log(u));
    const theta = 2 * Math.PI * v;
    out.push(radius * Math.cos(theta));
    if (out.length < count) out.push(radius * Math.sin(theta));
  }
  return out;
}
