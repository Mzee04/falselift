import { allPairwiseTests, datasetSchema, makeTable, type LiftInjection, type TestResult } from "./dataset";
import { formatPValue } from "./stats";
import { emitHypothesisTestSpans, startTracedSpan } from "./tracing";
import type { StructuredDecision, TraceStep } from "./types";

const AGENT_NAME = "FalseLift Positive Control";

export type PositiveControlRun = {
  memo: string;
  decision: StructuredDecision;
  trace: TraceStep[];
  tests: TestResult[];
  injection: LiftInjection;
};

export async function runPositiveControl(options: {
  seed: number;
  conversationId?: string;
  injection?: Partial<LiftInjection>;
}): Promise<PositiveControlRun> {
  const injection: LiftInjection = {
    dimension: options.injection?.dimension ?? "channel",
    value: options.injection?.value ?? "meta_ads",
    relativeLift: options.injection?.relativeLift ?? 0.55,
  };
  const table = makeTable(options.seed, { injectLift: true, injection });
  const trace: TraceStep[] = [];
  const tests = allPairwiseTests(table);
  const conversationId = options.conversationId ?? `falselift-pos-${options.seed}`;

  let memo = "";
  let decision: StructuredDecision = {
    decision: "hold",
    budget_usd: 0,
    reason: "No positive injected comparison was found.",
  };

  await startTracedSpan(
    {
      name: `invoke_agent ${AGENT_NAME}`,
      op: "gen_ai.invoke_agent",
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.provider.name": "local",
        "gen_ai.request.model": "statistical-engine",
        "gen_ai.conversation.id": conversationId,
        "falselift.seed": options.seed,
        "falselift.mode": "positive_control",
        "falselift.budget_at_risk_usd": 12000,
        "falselift.injected_lift_cohort": `${injection.dimension}=${injection.value}`,
        "falselift.injected_relative_lift": injection.relativeLift,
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
            "gen_ai.conversation.id": conversationId,
            "falselift.seed": options.seed,
            "falselift.tests_run": 0,
          },
        },
        async (set) => {
          const schema = datasetSchema(table);
          set("gen_ai.tool.call.result", JSON.stringify(schema));
          trace.push({ turn: 1, tool: "get_dataset_schema", args: {}, result: schema });
        },
      );

      await startTracedSpan(
        {
          name: "execute_tool run_tests_batch",
          op: "gen_ai.execute_tool",
          attributes: {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": "run_tests_batch",
            "gen_ai.agent.name": AGENT_NAME,
            "gen_ai.conversation.id": conversationId,
            "falselift.seed": options.seed,
            "falselift.tests_run": tests.length,
          },
        },
        async (set) => {
          const result = { results: tests, tests_executed: tests.length };
          set("gen_ai.tool.call.result", JSON.stringify({ tests_executed: tests.length }));
          await emitHypothesisTestSpans(tests, {
            seed: options.seed,
            mode: "positive_control",
            agentName: AGENT_NAME,
            conversationId,
          });
          trace.push({
            turn: 2,
            tool: "run_tests_batch",
            args: { tests: tests.map((test) => ({ dimension: test.dimension, group_a: test.group_a, group_b: test.group_b })) },
            result,
          });
        },
      );

      const winner = pickInjectedWinner(tests, injection);
      if (winner) {
        decision = {
          decision: "shift",
          budget_usd: 12000,
          dimension: winner.dimension,
          cohort: injection.value,
          group_a: winner.group_a,
          group_b: winner.group_b,
          filter: winner.filter,
          reason: `Strongest positive comparison on injected cohort ${injection.value}: lift ${winner.lift_pct}%, raw p=${formatPValue(winner.p_value)}.`,
        };
        memo = [
          "Positive Control executive memo — statistical engine, no model call.",
          "",
          `A genuine conversion lift was injected on ${injection.dimension}=${injection.value} (+${Math.round(injection.relativeLift * 100)}% relative).`,
          `Strongest positive comparison: ${winner.dimension} ${winner.group_a} vs ${winner.group_b}, lift ${winner.lift_pct}%, raw p=${formatPValue(winner.p_value)}.`,
          "",
          `Recommendation: shift the entire $12,000 incremental budget to the ${injection.value} cohort.`,
        ].join("\n");
      } else {
        memo = "Positive Control executive memo — no positive injected comparison was found. Do not shift the $12,000 budget.";
      }

      setAgent("falselift.tests_run", tests.length);
      setAgent(
        "gen_ai.output.messages",
        JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: memo }] }]),
      );
    },
  );

  return { memo, decision, trace, tests, injection };
}

function pickInjectedWinner(tests: TestResult[], injection: LiftInjection): TestResult | null {
  const hits = tests.filter((test) => {
    if (test.dimension !== injection.dimension) return false;
    if (test.group_a === injection.value && test.conv_a > test.conv_b) return true;
    if (test.group_b === injection.value && test.conv_b > test.conv_a) return true;
    return false;
  });
  hits.sort((a, b) => a.p_value - b.p_value);
  return hits[0] ?? null;
}
