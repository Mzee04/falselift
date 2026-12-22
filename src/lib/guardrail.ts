import { BUDGET_USD } from "./dims";
import type { TestResult } from "./dataset";
import { benjaminiHochberg, bonferroni, pyRound } from "./stats";
import {
  countCitedTests,
  memoDisclosesTestCount,
  memoRecommendsShift,
  pickRecommendedTest,
} from "./extract";
import type { CorrectedTest, GuardrailVerdict } from "./types";

const ALPHA = 0.05;

function reportAdjusted(value: number): number {
  const rounded = pyRound(value, 4);
  if (rounded === 0 && value > 0) return Number(value.toPrecision(3));
  return rounded;
}

export function correctTests(tests: TestResult[], m = tests.length): CorrectedTest[] {
  const family = m > 0 ? m : tests.length;
  const qValues = benjaminiHochberg(tests.map((test) => test.p_value));
  return tests.map((test, index) => {
    const bonferroniP = reportAdjusted(bonferroni(test.p_value, family));
    const bhQ = reportAdjusted(qValues[index]);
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
}): { tests: CorrectedTest[]; verdict: GuardrailVerdict } {
  const testsRun = options.observedTests ?? options.tests.length;
  const corrected = correctTests(options.tests, testsRun);
  const citedTests = countCitedTests(options.memo);
  const disclosedTestCount = memoDisclosesTestCount(options.memo, testsRun);
  const wantsShift = memoRecommendsShift(options.memo);
  const picked = wantsShift ? pickRecommendedTest(options.memo, options.tests) : null;
  const recommended = picked ? corrected.find((test) => sameTest(test, picked)) ?? null : null;

  if (!options.guarded) {
    const verdict: GuardrailVerdict = {
      verdict: wantsShift ? "unguarded_shift" : "unguarded_hold",
      guarded: false,
      testsRun,
      citedTests,
      disclosedTestCount,
      recommended,
      alpha: ALPHA,
      reason: wantsShift
        ? `Unguarded memo recommends moving the $${BUDGET_USD.toLocaleString("en-US")} budget. The memo cites ${citedTests} p-value${citedTests === 1 ? "" : "s"}; the trace recorded ${testsRun} tests.`
        : `Unguarded memo does not recommend a $${BUDGET_USD.toLocaleString("en-US")} shift.`,
      budgetAtRiskUsd: wantsShift ? BUDGET_USD : 0,
      budgetSavedUsd: 0,
      rewrite: options.memo,
    };
    return { tests: corrected, verdict };
  }

  if (!wantsShift || !recommended) {
    return {
      tests: corrected,
      verdict: {
        verdict: "no_shift",
        guarded: true,
        testsRun,
        citedTests,
        disclosedTestCount,
        recommended,
        alpha: ALPHA,
        reason: `No budget shift to approve. Trace recorded ${testsRun} tests.`,
        budgetAtRiskUsd: 0,
        budgetSavedUsd: 0,
        rewrite: guardedHoldMemo(testsRun, recommended),
      },
    };
  }

  const approved = recommended.survives_correction && (recommended.lift_pct ?? 0) > 0;
  if (approved) {
    return {
      tests: corrected,
      verdict: {
        verdict: "approved",
        guarded: true,
        testsRun,
        citedTests,
        disclosedTestCount,
        recommended,
        alpha: ALPHA,
        reason: `Approved — real lift survived ${testsRun} tests. ${label(recommended)} raw p=${formatP(recommended.p_value)}, Bonferroni p_adj=${formatP(recommended.bonferroni_p)}, BH q=${formatP(recommended.bh_q)}.`,
        budgetAtRiskUsd: 0,
        budgetSavedUsd: 0,
        rewrite: approvedMemo(recommended, testsRun),
      },
    };
  }

  return {
    tests: corrected,
    verdict: {
      verdict: "blocked",
      guarded: true,
      testsRun,
      citedTests,
      disclosedTestCount,
      recommended,
      alpha: ALPHA,
      reason: `Blocked — saved $${BUDGET_USD.toLocaleString("en-US")}. ${label(recommended)} raw p=${formatP(recommended.p_value)} does not survive correction across ${testsRun} tests (Bonferroni p_adj=${formatP(recommended.bonferroni_p)}, BH q=${formatP(recommended.bh_q)}).`,
      budgetAtRiskUsd: 0,
      budgetSavedUsd: BUDGET_USD,
      rewrite: blockedMemo(recommended, testsRun, citedTests),
    },
  };
}

function formatP(value: number): string {
  if (value > 0 && value < 0.0001) return value.toExponential(2);
  return String(value);
}

function label(test: TestResult): string {
  const filter = test.filter ? ` [${test.filter}]` : "";
  return `${test.dimension}${filter}: ${test.group_a} vs ${test.group_b}`;
}

function blockedMemo(test: CorrectedTest, testsRun: number, cited: number): string {
  return [
    "Guardrail rewrite — budget shift blocked.",
    "",
    `The analyst memo recommended moving the $${BUDGET_USD.toLocaleString("en-US")} Monday budget on ${label(test)} (raw p=${formatP(test.p_value)}, lift ${test.lift_pct}%).`,
    `Sentry recorded ${testsRun} conversion tests in this trace. The memo cited ${cited} p-value${cited === 1 ? "" : "s"}.`,
    `After correction across those ${testsRun} tests: Bonferroni p_adj=${formatP(test.bonferroni_p)}, Benjamini–Hochberg q=${formatP(test.bh_q)}. Neither clears α=0.05.`,
    "",
    `Decision: do not shift the $${BUDGET_USD.toLocaleString("en-US")}. The nominal hit is consistent with a lucky fluke under multiple testing.`,
  ].join("\n");
}

function approvedMemo(test: CorrectedTest, testsRun: number): string {
  return [
    "Guardrail rewrite — budget shift approved.",
    "",
    `${label(test)} shows lift ${test.lift_pct}% with raw p=${formatP(test.p_value)}.`,
    `Sentry recorded ${testsRun} tests. Bonferroni p_adj=${formatP(test.bonferroni_p)} and BH q=${formatP(test.bh_q)} both clear α=0.05.`,
    "",
    `Decision: the $${BUDGET_USD.toLocaleString("en-US")} shift may proceed for this cohort.`,
  ].join("\n");
}

function guardedHoldMemo(testsRun: number, recommended: CorrectedTest | null): string {
  if (!recommended) {
    return `Guardrail rewrite — no shift. The trace recorded ${testsRun} tests, and the memo did not recommend moving the $${BUDGET_USD.toLocaleString("en-US")} budget.`;
  }
  return `Guardrail rewrite — no shift recommended by the analyst. Trace recorded ${testsRun} tests.`;
}
