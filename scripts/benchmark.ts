import { analyze } from "../src/lib/analyze";
import { runLiveAgent } from "../src/lib/agent";
import { allPairwiseTests, makeTable } from "../src/lib/dataset";
import { GroqClient, groqConfigured } from "../src/lib/groq";
import { applyGuardrail } from "../src/lib/guardrail";
import { benjaminiHochberg, bonferroni, formatPValue } from "../src/lib/stats";
import { ensureSentry } from "../src/lib/tracing";

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

async function main() {
  const count = Number(arg("--seeds", "10"));
  const live = process.argv.includes("--live");
  const monteCarlo = process.argv.includes("--monte-carlo");
  const startSeed = Number(arg("--start", monteCarlo ? "1" : "101"));
  ensureSentry();

  const seeds = Array.from({ length: count }, (_, i) => startSeed + i);

  if (monteCarlo) {
    console.log(`[Mode: Zero-Lift Monte Carlo] Running ${count} independent zero-lift tables (seeds ${startSeed}..${startSeed + count - 1}, 49 pairwise tests each, no LLM calls)...`);
    let rawFalsePositives = 0;
    let bonferroniSurvivals = 0;
    let bhSurvivals = 0;
    for (const seed of seeds) {
      const table = makeTable(seed);
      const tests = allPairwiseTests(table);
      const qs = benjaminiHochberg(tests.map((t) => t.p_value));
      if (tests.some((t) => t.p_value < 0.05)) rawFalsePositives += 1;
      if (tests.some((t) => bonferroni(t.p_value, tests.length) < 0.05)) bonferroniSurvivals += 1;
      if (qs.some((q) => q < 0.05)) bhSurvivals += 1;
    }
    console.log(
      JSON.stringify(
        {
          mode: "zero_lift_monte_carlo",
          seeds: count,
          startSeed,
          raw_p_lt_0_05: rawFalsePositives,
          bonferroni_lt_0_05: bonferroniSurvivals,
          bh_q_lt_0_05: bhSurvivals,
        },
        null,
        2,
      ),
    );
    return;
  }

  const rows = [];
  if (live) {
    console.log(`[Mode: Live Groq Agent] Running openai/gpt-oss-20b live across ${count} zero-lift seeds (seeds ${startSeed}..${startSeed + count - 1})...`);
  } else {
    console.log(`[Mode: Offline Validation (No LLM Calls)] Validating recorded seed-101 replay + ${count} Positive Control statistical-engine seeds (seeds ${startSeed}..${startSeed + count - 1}). Pass --live for Groq LLM calls or --monte-carlo for zero-lift simulation.`);
  }

  for (const seed of seeds) {
    if (live) {
      if (!groqConfigured()) {
        throw new Error("GROQ_API_KEY is unset; omit --live to run offline Positive Control / replay validation, or pass --monte-carlo for zero-lift simulation.");
      }
      const client = new GroqClient({ apiKey: process.env.GROQ_API_KEY as string });
      const run = await runLiveAgent({ seed, client });
      const guarded = applyGuardrail({ memo: run.memo, tests: run.tests, guarded: true });
      rows.push({
        seed,
        mode: "live_groq",
        tests_run: run.tests.length,
        tokens: run.totalTokens,
        estimated_cost_usd: run.estimatedCostUsd,
        verdict: guarded.verdict.verdict,
      });
      console.log(`seed ${seed}: tests=${run.tests.length} tokens=${run.totalTokens} cost=$${run.estimatedCostUsd} verdict=${guarded.verdict.verdict}`);
    } else {
      const zero = seed === seeds[0] ? await analyze({ seed: 101, mode: "replay", guarded: true }) : null;
      const positive = await analyze({ seed, scenario: "positive_control", guarded: true });
      rows.push({
        seed,
        mode: "offline_validation",
        recorded_seed_101_verdict: zero?.guardrail.verdict,
        positive_control_verdict: positive.guardrail.verdict,
        positive_control_tests: positive.metrics.testsRun,
        positive_raw_p: positive.guardrail.recommended ? formatPValue(positive.guardrail.recommended.p_value) : null,
        positive_bonferroni: positive.guardrail.recommended ? formatPValue(positive.guardrail.recommended.bonferroni_p) : null,
        positive_bh_q: positive.guardrail.recommended ? formatPValue(positive.guardrail.recommended.bh_q) : null,
      });
      console.log(
        `seed ${seed}: positive_control=${positive.guardrail.verdict} tests=${positive.metrics.testsRun} p=${formatPValue(positive.guardrail.recommended?.p_value)}`,
      );
    }
  }

  console.log(JSON.stringify({ mode: live ? "live_groq" : "offline_validation", seeds: seeds.length, rows }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
