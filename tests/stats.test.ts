import { describe, expect, it } from "vitest";
import { benjaminiHochberg, bonferroni, pyRound, twoPropZ } from "../src/lib/stats";

describe("two_prop_z", () => {
  it("matches the seed-101 SAVE15 vs WELCOME10 pilot result", () => {
    const result = twoPropZ(75, 1407, 74, 2274);
    expect(result).not.toBeNull();
    expect(pyRound(result!.p1, 4)).toBe(0.0533);
    expect(pyRound(result!.p2, 4)).toBe(0.0325);
    expect(pyRound((result!.p1 / result!.p2 - 1) * 100, 2)).toBe(63.8);
    expect(pyRound(result!.z, 3)).toBe(3.106);
    expect(pyRound(result!.pValue, 4)).toBe(0.0019);
  });

  it("returns null for an empty group", () => {
    expect(twoPropZ(0, 0, 1, 10)).toBeNull();
  });
});

describe("multiple-testing correction", () => {
  it("applies Bonferroni as min(1, p * M)", () => {
    expect(bonferroni(0.0019, 49)).toBeCloseTo(0.0931, 6);
    expect(bonferroni(0.0459, 26)).toBe(1);
    expect(bonferroni(0.2, 10)).toBe(1);
  });

  it("computes Benjamini-Hochberg q-values", () => {
    const q = benjaminiHochberg([0.01, 0.04, 0.03, 0.005]);
    // ordered p: 0.005, 0.01, 0.03, 0.04
    // raw: 0.02, 0.02, 0.04, 0.04
    expect(q[3]).toBeCloseTo(0.02, 8);
    expect(q[0]).toBeCloseTo(0.02, 8);
    expect(q[2]).toBeCloseTo(0.04, 8);
    expect(q[1]).toBeCloseTo(0.04, 8);
  });
});
