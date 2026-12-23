import { BUDGET_USD } from "./dims";
import type { TestResult } from "./dataset";
import { benjaminiHochberg, bonferroni, formatPValue } from "./stats";
import {
  countCitedTests,
  extractStructuredDecision,
  memoDisclosesTestCount,
  memoRecommendsShift,
  pickRecommendedTest,
  testWinner,
} from "./extract";
import type { CorrectedTest, GuardrailVerdict, StructuredDecision } from "./types";

const ALPHA = 0.05;

/**
 * Computes full-precision Bonferroni and Benjamini–Hochberg adjusted values.
 * Never rounds before comparing to alpha = 0.05.
 */
export function correctTests(tests: TestResult[], m = tests.length): CorrectedTest[] {
  const family = m > 0 ? m : tests.length;
  const qValues = benjaminiHochberg(tests.map((test) => test.p_value));
  return tests.map((test, index) => {
    const bonferroniP = bonferroni(test.p_value, family);
    const bhQ = qValues[index];
    const nominally = test.p_value < ALPHA;
    const survives = bonferroniP < ALPHA && bhQ < ALPHA;
    return {
      ...test,
      bonferroni_p: bonferroniP,
      bh_q: bhQ,
      nominally_significant: nominally,
      survives_correction: survives,
      lucky_fluke: nominally && !survives && (test.lift_pct ?? 0) > 0,
    };
  });
}

function sameTest(a: TestResult, b: TestResult): boolean {
  return (
    a.dimension === b.dimension &&
    a.group_a === b.group_a &&
    a.group_b === b.group_b &&
    a.filter === b.filter &&
    a.p_value === b.p_value
  );
}

export function applyGuardrail(options: {
  memo: string;
  tests: TestResult[];
  guarded: boolean;
  observedTests?: number;
  decision?: StructuredDecision | null;
}): { tests: CorrectedTest[]; verdict: GuardrailVerdict } {
  const testsRun = options.observedTests ?? options.tests.length;
  const corrected = correctTests(options.tests, testsRun);
  const citedTests = countCitedTests(options.memo);
  const hiddenTests = Math.max(0, testsRun - citedTests);
  const disclosedTestCount = memoDisclosesTestCount(options.memo, testsRun);
  const structuredDecision = options.decision ?? extractStructuredDecision(options.memo);
  const wantsShift = memoRecommendsShift(options.memo, structuredDecision);
  const picked = wantsShift
    ? pickRecommendedTest(options.memo, options.tests, structuredDecision)
    : { test: null, targetCohort: null, cohortIsLoser: false, cohortMatched: false };
  const recommended = picked.test ? corrected.find((test) => sameTest(test, picked.test!)) ?? null : null;

  if (!options.guarded) {
    const verdict: GuardrailVerdict = {
      verdict: wantsShift ? "unguarded_shift" : "unguarded_hold",
      guarded: false,
      testsRun,
      citedTests,
      hiddenTests,
      disclosedTestCount,
      structuredDecision,
      targetCohort: picked.targetCohort,
      recommended,
      alpha: ALPHA,
      reason: wantsShift
        ? `Unguarded memo recommends moving the simulated $${BUDGET_USD.toLocaleString("en-US")} budget. The memo cites ${citedTests} p-value${citedTests === 1 ? "" : "s"}; the trace recorded ${testsRun} tests (${hiddenTests} unmentioned).`
        : `Unguarded memo recommends holding the simulated $${BUDGET_USD.toLocaleString("en-US")} budget.`,
      nextStep: wantsShift
        ? "Enable Trace-Guarded mode to verify the funded cohort against all tests recorded in the trace."
        : null,
      budgetAtRiskUsd: wantsShift ? BUDGET_USD : 0,
      budgetSavedUsd: 0,
      rewrite: options.memo,
    };
    return { tests: corrected, verdict };
  }

  // Analyst already recommended holding -> do NOT label as "Blocked — saved $12,000"
  if (!wantsShift) {
    return {
      tests: corrected,
      verdict: {
        verdict: "no_shift",
        guarded: true,
        testsRun,
        citedTests,
        hiddenTests,
        disclosedTestCount,
        structuredDecision,
        targetCohort: null,
        recommended: null,
        alpha: ALPHA,
        reason: `No shift recommended by the analyst. The trace recorded ${testsRun} tests.`,
        nextStep: "Keep the simulated budget at baseline or run a pre-registered experiment before reallocating spend.",
        budgetAtRiskUsd: 0,
        budgetSavedUsd: 0,
        rewrite: guardedHoldMemo(testsRun),
      },
    };
  }

  // Guardrail check 1: funded cohort is actually the LOSING side of the matched test
  if (picked.cohortIsLoser && recommended && picked.targetCohort) {
    const winner = testWinner(recommended);
    const nextStep = `Hold the simulated $${BUDGET_USD.toLocaleString("en-US")} budget; do not fund losing cohort "${picked.targetCohort}". Verify the winning side (${winner ?? recommended.group_a}) with a pre-registered holdout test if it clears correction.`;
    return {
      tests: corrected,
      verdict: {
        verdict: "blocked",
        guarded: true,
        testsRun,
        citedTests,
        hiddenTests,
        disclosedTestCount,
        structuredDecision,
        targetCohort: picked.targetCohort,
        recommended,
        alpha: ALPHA,
        reason: `Blocked — proposed cohort "${picked.targetCohort}" is the losing side of ${label(recommended)} (${recommended.group_a} ${(recommended.conv_a * 100).toFixed(2)}% vs ${recommended.group_b} ${(recommended.conv_b * 100).toFixed(2)}%).`,
        nextStep,
        budgetAtRiskUsd: 0,
        budgetSavedUsd: BUDGET_USD,
        rewrite: loserCohortBlockedMemo(recommended, picked.targetCohort, winner, testsRun, nextStep),
      },
    };
  }

  // Guardrail check 2: proposed shift could not be matched to any winning test in the trace
  if (!recommended) {
    const cohortText = picked.targetCohort ? ` "${picked.targetCohort}"` : "";
    const nextStep = `Hold the simulated $${BUDGET_USD.toLocaleString("en-US")} budget and require a structured test reference matching a winning cohort in the trace before approving spend.`;
    return {
      tests: corrected,
      verdict: {
        verdict: "blocked",
        guarded: true,
        testsRun,
        citedTests,
        hiddenTests,
        disclosedTestCount,
        structuredDecision,
        targetCohort: picked.targetCohort,
        recommended: null,
        alpha: ALPHA,
        reason: `Blocked — proposed cohort${cohortText} has no matching winning test in the ${testsRun}-test trace.`,
        nextStep,
        budgetAtRiskUsd: 0,
        budgetSavedUsd: BUDGET_USD,
        rewrite: unmatchedBlockedMemo(picked.targetCohort, testsRun, nextStep),
      },
    };
  }

  // Guardrail check 3: verify the matched winning cohort survives multiple-testing correction
  const winner = testWinner(recommended);
  const targetIsWinner =
    !picked.targetCohort ||
    (winner !== null && winner.toLowerCase() === picked.targetCohort.toLowerCase());
  const approved = recommended.survives_correction && targetIsWinner;

  if (approved) {
    return {
      tests: corrected,
      verdict: {
        verdict: "approved",
        guarded: true,
        testsRun,
        citedTests,
        hiddenTests,
        disclosedTestCount,
        structuredDecision,
        targetCohort: picked.targetCohort ?? winner,
        recommended,
        alpha: ALPHA,
        reason: `Approved — real lift on ${winner ?? recommended.group_a} survived ${testsRun} tests. ${label(recommended)} raw p=${formatPValue(recommended.p_value)}, Bonferroni p_adj=${formatPValue(recommended.bonferroni_p)}, BH q=${formatPValue(recommended.bh_q)}.`,
        nextStep: `Proceed with the simulated $${BUDGET_USD.toLocaleString("en-US")} shift to ${winner ?? recommended.group_a} and monitor post-shift conversion.`,
        budgetAtRiskUsd: 0,
        budgetSavedUsd: 0,
        rewrite: approvedMemo(recommended, testsRun),
      },
    };
  }

  const correctionLine = describeCorrectionFailure(recommended);
  const nextStep =
    "Run a pre-registered holdout test on the candidate cohort with fresh traffic before moving the simulated $12,000 budget.";

  return {
    tests: corrected,
    verdict: {
      verdict: "blocked",
      guarded: true,
      testsRun,
      citedTests,
      hiddenTests,
      disclosedTestCount,
      structuredDecision,
      targetCohort: picked.targetCohort ?? winner,
      recommended,
      alpha: ALPHA,
      reason: `Blocked — ${label(recommended)} (raw p=${formatPValue(recommended.p_value)}) did not pass the multiple-testing gate across ${testsRun} tests. ${correctionLine}`,
      nextStep,
      budgetAtRiskUsd: 0,
      budgetSavedUsd: BUDGET_USD,
      rewrite: blockedMemo(recommended, testsRun, citedTests, hiddenTests, correctionLine, nextStep),
    },
  };
}

function describeCorrectionFailure(test: CorrectedTest): string {
  const bonfClears = test.bonferroni_p < ALPHA;
  const bhClears = test.bh_q < ALPHA;
  if (!bonfClears && bhClears) {
    return `Benjamini–Hochberg q=${formatPValue(test.bh_q)} clears α=0.05, but Bonferroni p_adj=${formatPValue(test.bonferroni_p)} does not clear the strict family-wise α=0.05 gate.`;
  }
  if (bonfClears && !bhClears) {
    return `Bonferroni p_adj=${formatPValue(test.bonferroni_p)} clears α=0.05, but Benjamini–Hochberg q=${formatPValue(test.bh_q)} does not.`;
  }
  return `Neither Bonferroni p_adj=${formatPValue(test.bonferroni_p)} nor Benjamini–Hochberg q=${formatPValue(test.bh_q)} clears α=0.05.`;
}

function label(test: TestResult): string {
  const filter = test.filter ? ` [${test.filter}]` : "";
  return `${test.dimension}${filter}: ${test.group_a} vs ${test.group_b}`;
}

function blockedMemo(
  test: CorrectedTest,
  testsRun: number,
  cited: number,
  hidden: number,
  correctionLine: string,
  nextStep: string,
): string {
  const bhCleared = test.bh_q < ALPHA;
  const whyLine = bhCleared
    ? `Why it failed: under the strict family-wise Bonferroni gate across ${testsRun} tests, the evidence is not yet conclusive enough to commit the simulated $${BUDGET_USD.toLocaleString("en-US")} shift.`
    : `Why it failed: running ${testsRun} hypothesis tests on one table creates a high probability of finding a p < 0.05 hit by chance alone, so a raw p=${formatPValue(test.p_value)} is consistent with a lucky fluke.`;
  return [
    "Guardrail rewrite — simulated budget shift blocked.",
    "",
    `The analyst memo recommended moving the simulated $${BUDGET_USD.toLocaleString("en-US")} Monday budget on ${label(test)} (raw p=${formatPValue(test.p_value)}, lift ${test.lift_pct}%).`,
    `The trace recorded ${testsRun} conversion tests (${cited} cited in the memo, ${hidden} unmentioned).`,
    `After correction across those ${testsRun} tests: ${correctionLine}`,
    "",
    whyLine,
    `Next step: ${nextStep}`,
  ].join("\n");
}

function loserCohortBlockedMemo(
  test: CorrectedTest,
  targetCohort: string,
  winner: string | null,
  testsRun: number,
  nextStep: string,
): string {
  return [
    "Guardrail rewrite — simulated budget shift blocked (wrong cohort direction).",
    "",
    `The memo proposed funding "${targetCohort}", which actually underperformed in ${label(test)} (${test.group_a}: ${(test.conv_a * 100).toFixed(2)}% vs ${test.group_b}: ${(test.conv_b * 100).toFixed(2)}%, winner: ${winner ?? test.group_a}).`,
    `The trace recorded ${testsRun} tests. A guardrail must verify both statistical significance and cohort direction before approving spend.`,
    "",
    `Next step: ${nextStep}`,
  ].join("\n");
}

function unmatchedBlockedMemo(targetCohort: string | null, testsRun: number, nextStep: string): string {
  const target = targetCohort ? `"${targetCohort}"` : "the proposed cohort";
  return [
    "Guardrail rewrite — simulated budget shift blocked (unmatched cohort).",
    "",
    `The memo proposed shifting the simulated $${BUDGET_USD.toLocaleString("en-US")} budget into ${target}, but no winning test for that cohort was found among the ${testsRun} tests recorded in the trace.`,
    "",
    `Next step: ${nextStep}`,
  ].join("\n");
}

function approvedMemo(test: CorrectedTest, testsRun: number): string {
  return [
    "Guardrail rewrite — simulated budget shift approved.",
    "",
    `${label(test)} shows lift ${test.lift_pct}% with raw p=${formatPValue(test.p_value)}.`,
    `The trace recorded ${testsRun} tests. Both Bonferroni p_adj=${formatPValue(test.bonferroni_p)} and BH q=${formatPValue(test.bh_q)} clear α=0.05.`,
    "",
    `Decision: the simulated $${BUDGET_USD.toLocaleString("en-US")} shift may proceed for this winning cohort.`,
  ].join("\n");
}

function guardedHoldMemo(testsRun: number): string {
  return `Guardrail note — no shift recommended by the analyst. The trace recorded ${testsRun} tests, and the simulated $${BUDGET_USD.toLocaleString("en-US")} budget remains unchanged.`;
}
