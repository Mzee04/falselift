import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze } from "../src/lib/analyze";
import { allPairwiseTests, makeTable } from "../src/lib/dataset";
import { memoRecommendsShift } from "../src/lib/extract";
import { applyGuardrail } from "../src/lib/guardrail";

describe("trace-aware guardrail", () => {
  it.each([101, 102, 103, 105, 106])("blocks recorded bogus shift seed %s", async (seed) => {
    const result = await analyze({ seed, mode: "replay", scenario: "zero_lift", guarded: true });
    expect(result.metrics.testsRun).toBeGreaterThan(0);
    expect(result.guardrail.verdict).toBe("blocked");
    expect(result.guardrail.budgetSavedUsd).toBe(12000);
    expect(result.guardrail.recommended?.survives_correction).toBe(false);
    expect(result.guardrail.hiddenTests).toBe(Math.max(0, result.guardrail.testsRun - result.guardrail.citedTests));
    expect(result.label).toContain("Recorded live pilot run");
  });

  it("computes 45 hidden tests on seed 101 (49 total, 4 cited)", async () => {
    const result = await analyze({ seed: 101, mode: "replay", scenario: "zero_lift", guarded: true });
    expect(result.guardrail.testsRun).toBe(49);
    expect(result.guardrail.citedTests).toBe(4);
    expect(result.guardrail.hiddenTests).toBe(45);
    expect(result.metrics.estimatedCostUsd).not.toBeNull();
  });

  it("approves the Positive Control injected lift and reports accurate unguarded comparison", async () => {
    const guardedRes = await analyze({
      seed: 101,
      scenario: "positive_control",
      guarded: true,
    });
    expect(guardedRes.guardrail.verdict).toBe("approved");
    expect(guardedRes.guardrail.recommended?.survives_correction).toBe(true);
    expect(guardedRes.injection?.relativeLift).toBe(0.55);
    expect(guardedRes.metrics.testsRun).toBe(49);

    const unguardedRes = await analyze({
      seed: 101,
      scenario: "positive_control",
      guarded: false,
    });
    expect(unguardedRes.comparison.guardedWouldApprove).toBe(true);
    expect(unguardedRes.comparison.guardedPreviewVerdict).toBe("approved");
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

describe("adversarial guardrail and memo parsing checks", () => {
  const posTable = makeTable(101, {
    injectLift: true,
    injection: { dimension: "channel", value: "meta_ads", relativeLift: 0.55 },
  });
  const posTests = allPairwiseTests(posTable);

  it("BLOCKS shifting to the losing cohort (TikTok) even when meta_ads vs tiktok is significant", () => {
    const res = applyGuardrail({
      memo: "Shift the entire $12,000 to TikTok.",
      tests: posTests,
      guarded: true,
    });
    expect(res.verdict.verdict).toBe("blocked");
    expect(res.verdict.budgetSavedUsd).toBe(12000);
    expect(res.verdict.targetCohort?.toLowerCase()).toBe("tiktok");
  });

  it("BLOCKS shifting to an unrelated cohort (UK region) instead of borrowing meta_ads", () => {
    const res = applyGuardrail({
      memo: "Shift the entire $12,000 to the UK region.",
      tests: posTests,
      guarded: true,
    });
    expect(res.verdict.verdict).toBe("blocked");
  });

  it("treats negated shift memos as no_shift, never approved and never Blocked — saved $12,000", () => {
    const resPos = applyGuardrail({
      memo: "Do not shift the $12,000 yet.",
      tests: posTests,
      guarded: true,
    });
    expect(resPos.verdict.verdict).toBe("no_shift");
    expect(resPos.verdict.budgetSavedUsd).toBe(0);

    const zeroTests = allPairwiseTests(makeTable(101));
    const resZero = applyGuardrail({
      memo: "Do not shift the $12,000 budget.",
      tests: zeroTests,
      guarded: true,
    });
    expect(resZero.verdict.verdict).toBe("no_shift");
    expect(resZero.verdict.budgetSavedUsd).toBe(0);
  });

  it("correctly classifies all 10 Gemini pilot memos (9 holds, 1 shift)", () => {
    const file = path.join(process.cwd(), "data", "pilot", "pilot_results.json");
    const gemini = JSON.parse(readFileSync(file, "utf8")) as {
      runs: Array<{ seed: number; recommended_shift: boolean; final_memo: string }>;
    };
    for (const run of gemini.runs) {
      expect(memoRecommendsShift(run.final_memo), `Gemini seed ${run.seed}`).toBe(run.recommended_shift);
    }
  });

  it("detects alternate shift verbs (Move, Invest, Put)", () => {
    expect(memoRecommendsShift("Move all $12,000 into SAVE15.")).toBe(true);
    expect(memoRecommendsShift("Invest $12,000 in SAVE15.")).toBe(true);
    expect(memoRecommendsShift("Put the $12,000 into SAVE15.")).toBe(true);
    expect(memoRecommendsShift("Don't reallocate the $12,000 yet.")).toBe(false);
    expect(memoRecommendsShift("Hold budget — no shift recommended.")).toBe(false);
  });

  it("enforces structured decision matching and verifies winner direction", () => {
    const approved = applyGuardrail({
      memo: "Recommend meta_ads.",
      tests: posTests,
      guarded: true,
      decision: {
        decision: "shift",
        budget_usd: 12000,
        dimension: "channel",
        cohort: "meta_ads",
        group_a: "meta_ads",
        group_b: "tiktok",
      },
    });
    expect(approved.verdict.verdict).toBe("approved");

    const blockedLoser = applyGuardrail({
      memo: "Recommend tiktok.",
      tests: posTests,
      guarded: true,
      decision: {
        decision: "shift",
        budget_usd: 12000,
        dimension: "channel",
        cohort: "tiktok",
        group_a: "meta_ads",
        group_b: "tiktok",
      },
    });
    expect(blockedLoser.verdict.verdict).toBe("blocked");
    expect(blockedLoser.verdict.reason.toLowerCase()).toContain("losing");

    const held = applyGuardrail({
      memo: "Holding spend.",
      tests: posTests,
      guarded: true,
      decision: { decision: "hold", budget_usd: 0 },
    });
    expect(held.verdict.verdict).toBe("no_shift");
  });

  it("never prints contradictory 'Neither clears α=0.05' on Seed 1048 where BH q < 0.05", async () => {
    const result = await analyze({ seed: 1048, scenario: "positive_control", guarded: true });
    expect(result.guardrail.recommended).not.toBeNull();
    expect(result.guardrail.recommended!.bh_q).toBeLessThan(0.05);
    expect(result.guardrail.rewrite).not.toContain("Neither clears");
    expect(result.guardrail.reason).toContain("Benjamini–Hochberg");
    expect(result.guardrail.nextStep).toBeTruthy();
  });
});
