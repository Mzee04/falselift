import { describe, expect, it } from "vitest";
import {
  benjaminiHochberg,
  bonferroni,
  erfc,
  estimateCostUsd,
  formatPValue,
  pyRound,
  twoPropZ,
} from "../src/lib/stats";

describe("two_prop_z and erfc tail precision", () => {
  it("matches the seed-101 SAVE15 vs WELCOME10 pilot result", () => {
    const result = twoPropZ(75, 1407, 74, 2274);
    expect(result).not.toBeNull();
    expect(pyRound(result!.p1, 4)).toBe(0.0533);
    expect(pyRound(result!.p2, 4)).toBe(0.0325);
    expect(pyRound((result!.p1 / result!.p2 - 1) * 100, 2)).toBe(63.8);
    expect(pyRound(result!.z, 3)).toBe(3.106);
    expect(pyRound(result!.pValue, 4)).toBe(0.0019);
    // Full precision preserved internally (not truncated to 4 decimals)
    expect(result!.pValue).not.toBe(0.0019);
  });

  it("preserves nonzero full-precision p-values for extreme z-scores (z=6, z=8)", () => {
    const pAt6 = erfc(6 / Math.SQRT2);
    const pAt8 = erfc(8 / Math.SQRT2);
    // True two-sided p(z=6) ≈ 1.973e-9, p(z=8) ≈ 1.244e-15
    expect(pAt6).toBeGreaterThan(1e-9);
    expect(pAt6).toBeLessThan(3e-9);
    expect(pAt8).toBeGreaterThan(1e-15);
    expect(pAt8).toBeLessThan(2e-15);

    // Extreme two-proportion z-test (z ≈ 10) must never collapse to 0
    const extreme = twoPropZ(600, 1000, 380, 1000);
    expect(extreme).not.toBeNull();
    expect(Math.abs(extreme!.z)).toBeGreaterThan(9);
    expect(extreme!.pValue).toBeGreaterThan(0);
    expect(formatPValue(extreme!.pValue)).toMatch(/e-/);
    expect(formatPValue(extreme!.pValue)).not.toBe("0");
    expect(bonferroni(extreme!.pValue, 49)).toBeGreaterThan(0);
  });

  it("returns null for an empty group", () => {
    expect(twoPropZ(0, 0, 1, 10)).toBeNull();
  });
});

describe("multiple-testing correction and pricing", () => {
  it("applies Bonferroni as min(1, p * M)", () => {
    expect(bonferroni(0.0019, 49)).toBeCloseTo(0.0931, 6);
    expect(bonferroni(0.0459, 26)).toBe(1);
    expect(bonferroni(0.2, 10)).toBe(1);
  });

  it("computes Benjamini-Hochberg q-values", () => {
    const q = benjaminiHochberg([0.01, 0.04, 0.03, 0.005]);
    expect(q[3]).toBeCloseTo(0.02, 8);
    expect(q[0]).toBeCloseTo(0.02, 8);
    expect(q[2]).toBeCloseTo(0.04, 8);
    expect(q[1]).toBeCloseTo(0.04, 8);
  });

  it("estimates Groq LLM USD cost accurately", () => {
    const cost = estimateCostUsd("openai/gpt-oss-20b", 9000, 1749);
    expect(cost).not.toBeNull();
    expect(cost!).toBeCloseTo(0.0012, 4);
    expect(estimateCostUsd("openai/gpt-oss-20b", null, null)).toBeNull();
  });
});
