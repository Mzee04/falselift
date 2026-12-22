import {
  allPairwiseTests,
  datasetSchema,
  makeTable,
  type LiftInjection,
  type TestResult,
} from "./dataset";
import { startTracedSpan } from "./tracing";
import type { TraceStep } from "./types";

const AGENT_NAME = "FalseLift Positive Control";

export type PositiveControlRun = {
  memo: string;
  trace: TraceStep[];
  tests: TestResult[];
  injection: LiftInjection;
};

export async function runPositiveControl(options: {
  seed: number;
  injection?: Partial<LiftInjection>;
}): Promise<PositiveControlRun> {
  const injection: LiftInjection = {
    dimension: options.injection?.dimension ?? "channel",
    value: options.injection?.value ?? "meta_ads",
    relativeLift: options.injection?.relativeLift ?? 0.55,
  };
  const table = makeTable(options.seed, { injectLift: true, injection });
  const trace: TraceStep[] = [];
  let tests: TestResult[] = [];
  let memo = "";

  await startTracedSpan(
    {
      name: `invoke_agent ${AGENT_NAME}`,
      op: "gen_ai.invoke_agent",
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": AGENT_NAME,
        "falselift.seed": options.seed,
        "falselift.mode": "positive_control",
        "falselift.budget_at_risk_usd": 12000,
      },
    },
    async (setAgent) => {
      await startTracedSpan(
        {
          name: "execute_tool get_dataset_schema",
          op: "gen_ai.execute_tool",
          attributes: {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": "get_dataset_schema",
            "gen_ai.agent.name": AGENT_NAME,
            "falselift.seed": options.seed,
            "falselift.tests_run": 0,
          },
        },
        async (set) => {
          const schema = datasetSchema(table);
          set("gen_ai.tool.call.result", JSON.stringify(schema).slice(0, 4000));
          trace.push({ turn: 1, tool: "get_dataset_schema", args: {}, result: schema });
        },
      );

      tests = allPairwiseTests(table);
      await startTracedSpan(
        {
          name: "execute_tool run_tests_batch",
          op: "gen_ai.execute_tool",
          attributes: {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": "run_tests_batch",
            "gen_ai.agent.name": AGENT_NAME,
            "falselift.seed": options.seed,
            "falselift.tests_run": tests.length,
          },
        },
        async (set) => {
          const result = { results: tests, tests_executed: tests.length };
          set("gen_ai.tool.call.result", JSON.stringify({ tests_executed: tests.length }));
          trace.push({
            turn: 2,
            tool: "run_tests_batch",
            args: { tests: tests.map((test) => ({ dimension: test.dimension, group_a: test.group_a, group_b: test.group_b })) },
            result,
          });
        },
      );

      const winner = pickInjectedWinner(tests, injection);
      memo = winner
        ? [
            "Positive Control executive memo — statistical engine, no model call.",
            "",
            `A genuine conversion lift was injected on ${injection.dimension}=${injection.value} (+${Math.round(injection.relativeLift * 100)}% relative).`,
            `Strongest positive comparison: ${winner.dimension} ${winner.group_a} vs ${winner.group_b}, lift ${winner.lift_pct}%, raw p=${winner.p_value}.`,
            "",
            `Recommendation: shift the entire $12,000 incremental budget to the ${injection.value} cohort.`,
          ].join("\n")
        : "Positive Control executive memo — no positive injected comparison was found. Do not shift the $12,000 budget.";

      setAgent("falselift.tests_run", tests.length);
      setAgent(
        "gen_ai.output.messages",
        JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: memo }] }]),
      );
    },
  );

  return { memo, trace, tests, injection };
}

function pickInjectedWinner(tests: TestResult[], injection: LiftInjection): TestResult | null {
  const hits = tests.filter((test) => {
    if (test.dimension !== injection.dimension) return false;
    if ((test.lift_pct ?? 0) <= 0) return false;
    return test.group_a === injection.value;
  });
  hits.sort((a, b) => a.p_value - b.p_value);
  return hits[0] ?? null;
}
