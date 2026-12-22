import { describe, expect, it } from "vitest";
import { analyze } from "../src/lib/analyze";

describe("trace-aware guardrail", () => {
  it.each([101, 102, 103, 105, 106])("blocks recorded bogus shift seed %s", async (seed) => {
    const result = await analyze({ seed, mode: "replay", scenario: "zero_lift", guarded: true });
    expect(result.metrics.testsRun).toBeGreaterThan(0);
    expect(result.guardrail.verdict).toBe("blocked");
    expect(result.guardrail.budgetSavedUsd).toBe(12000);
    expect(result.guardrail.recommended?.survives_correction).toBe(false);
    expect(result.label).toContain("Recorded live pilot run");
  });

  it("approves the Positive Control injected lift", async () => {
    const result = await analyze({
      seed: 101,
      scenario: "positive_control",
      guarded: true,
    });
    expect(result.guardrail.verdict).toBe("approved");
    expect(result.guardrail.recommended?.survives_correction).toBe(true);
    expect(result.injection?.relativeLift).toBe(0.55);
    expect(result.metrics.testsRun).toBe(49);
  });

  it("leaves the recorded seed-101 memo unguarded and marks $12,000 at risk", async () => {
    const result = await analyze({ seed: 101, mode: "replay", guarded: false });
    expect(result.guardrail.verdict).toBe("unguarded_shift");
    expect(result.guardrail.budgetAtRiskUsd).toBe(12000);
    expect(result.metrics.testsRun).toBe(49);
    expect(result.metrics.totalTokens).toBe(10749);
    expect(result.memo).toContain("SAVE15");
  });
});
