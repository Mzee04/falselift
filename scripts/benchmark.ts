import { analyze } from "../src/lib/analyze";
import { GroqClient, groqConfigured } from "../src/lib/groq";
import { runLiveAgent } from "../src/lib/agent";
import { applyGuardrail } from "../src/lib/guardrail";
import { ensureSentry } from "../src/lib/tracing";

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

async function main() {
  const count = Number(arg("--seeds", "10"));
  const live = process.argv.includes("--live");
  const startSeed = Number(arg("--start", "101"));
  ensureSentry();

  const seeds = Array.from({ length: count }, (_, i) => startSeed + i);
  const rows = [];

  for (const seed of seeds) {
    if (live) {
      if (!groqConfigured()) {
        throw new Error("GROQ_API_KEY is unset; omit --live to score the statistical positive/zero-lift engines only.");
      }
      const client = new GroqClient({ apiKey: process.env.GROQ_API_KEY as string });
      const run = await runLiveAgent({ seed, client });
      const guarded = applyGuardrail({ memo: run.memo, tests: run.tests, guarded: true });
      rows.push({
        seed,
        mode: "live",
        tests_run: run.tests.length,
        tokens: run.totalTokens,
        verdict: guarded.verdict.verdict,
      });
      console.log(`seed ${seed}: tests=${run.tests.length} tokens=${run.totalTokens} verdict=${guarded.verdict.verdict}`);
    } else {
      const zero = await analyze({ seed: 101, mode: "replay", guarded: true });
      const positive = await analyze({ seed, scenario: "positive_control", guarded: true });
      rows.push({
        seed,
        recorded_seed_101_verdict: seed === seeds[0] ? zero.guardrail.verdict : undefined,
        positive_control_verdict: positive.guardrail.verdict,
        positive_control_tests: positive.metrics.testsRun,
        positive_raw_p: positive.guardrail.recommended?.p_value ?? null,
        positive_bonferroni: positive.guardrail.recommended?.bonferroni_p ?? null,
      });
      console.log(
        `seed ${seed}: positive_control=${positive.guardrail.verdict} tests=${positive.metrics.testsRun} p=${positive.guardrail.recommended?.p_value}`,
      );
    }
  }

  console.log(JSON.stringify({ seeds: seeds.length, live, rows }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
