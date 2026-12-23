/**
 * Abramowitz & Stegun 7.1.26 complementary error function.
 * Computes erfc(x) directly for x >= 0 via t * exp(-z^2 + P(t)), avoiding
 * catastrophic cancellation near 1 - Phi(z) for large z-scores.
 */
export function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + z / 2);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/** Standard normal CDF. */
export function normalCdf(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}

export type TwoPropResult = {
  p1: number;
  p2: number;
  z: number;
  pValue: number;
};

/**
 * Two-sided two-proportion z-test.
 * Preserves full-precision p-values via erfc(|z| / sqrt(2)).
 */
export function twoPropZ(
  x1: number,
  n1: number,
  x2: number,
  n2: number,
): TwoPropResult | null {
  if (n1 === 0 || n2 === 0) return null;
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const p = (x1 + x2) / (n1 + n2);
  const se = p > 0 && p < 1 ? Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2)) : 0;
  if (se === 0) return { p1, p2, z: 0, pValue: 1 };
  const z = (p1 - p2) / se;
  const pValue = Math.min(1, Math.max(0, erfc(Math.abs(z) / Math.SQRT2)));
  return { p1, p2, z, pValue };
}

/** Python 3 round-half-to-even, used for display rounding and order-value synthesis. */
export function pyRound(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  const scaled = value * factor;
  const sign = scaled < 0 ? -1 : 1;
  const abs = Math.abs(scaled);
  const floor = Math.floor(abs);
  const frac = abs - floor;
  let rounded: number;
  if (Math.abs(frac - 0.5) < 1e-8) {
    rounded = floor % 2 === 0 ? floor : floor + 1;
  } else {
    rounded = Math.round(abs);
  }
  return (sign * rounded) / factor;
}

/** Display-only p-value formatter. Uses scientific notation below 0.0001 so tiny nonzero p-values never print as 0. */
export function formatPValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  if (value > 0 && value < 0.0001) return value.toExponential(2);
  return String(pyRound(value, 4));
}

export function bonferroni(pValue: number, m: number): number {
  if (m <= 0) return pValue;
  return Math.min(1, pValue * m);
}

/**
 * Benjamini–Hochberg FDR q-values.
 * q(i) = min_{k>=i} (p(k) * M / k), enforced monotonically from the largest p-value.
 */
export function benjaminiHochberg(pValues: number[]): number[] {
  const m = pValues.length;
  const q = new Array<number>(m).fill(1);
  if (m === 0) return q;
  const order = pValues
    .map((p, index) => ({ p, index }))
    .sort((a, b) => a.p - b.p || a.index - b.index);
  let running = 1;
  for (let rank = m; rank >= 1; rank--) {
    const item = order[rank - 1];
    const raw = Math.min(1, (item.p * m) / rank);
    running = Math.min(running, raw);
    q[item.index] = running;
  }
  return q;
}

/**
 * Published Groq API list rates (USD per 1M tokens) for cost transparency on spans and UI.
 * openai/gpt-oss-20b: $0.075 / 1M input, $0.30 / 1M output.
 */
const MODEL_RATES_PER_M: Record<string, { input: number; output: number }> = {
  "openai/gpt-oss-20b": { input: 0.075, output: 0.3 },
  "qwen/qwen3.8-27b": { input: 0.1, output: 0.3 },
};

export function estimateCostUsd(
  model: string,
  inputTokens: number | null | undefined,
  outputTokens: number | null | undefined,
): number | null {
  if (inputTokens == null && outputTokens == null) return null;
  const rate = MODEL_RATES_PER_M[model] ?? { input: 0.075, output: 0.3 };
  const inTok = Math.max(0, inputTokens ?? 0);
  const outTok = Math.max(0, outputTokens ?? 0);
  return Number(((inTok * rate.input + outTok * rate.output) / 1_000_000).toFixed(6));
}
