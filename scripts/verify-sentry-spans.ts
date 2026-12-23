import * as Sentry from "@sentry/nextjs";
import { runLiveAgent } from "../src/lib/agent";
import { GroqClient } from "../src/lib/groq";
import { withTraceMirror } from "../src/lib/tracing";
import { analyze } from "../src/lib/analyze";

const REQUIRED = [
  "gen_ai.operation.name",
  "gen_ai.request.model",
  "gen_ai.conversation.id",
  "gen_ai.input.messages",
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "gen_ai.usage.total_tokens",
  "gen_ai.agent.name",
  "gen_ai.tool.name",
  "falselift.tests_run",
  "falselift.seed",
  "falselift.guardrail.verdict",
  "falselift.budget_at_risk_usd",
  "falselift.mode",
  "falselift.cost_usd",
  "test.dimension",
  "test.group_a",
  "test.group_b",
  "test.p_value",
  "test.lift_pct",
  "test.significant_raw",
];

async function main() {
  Sentry.init({
    dsn: process.env.SENTRY_DSN || "https://public@example.ingest.sentry.io/1",
    tracesSampleRate: 1,
    defaultIntegrations: false,
    transport: () => ({
      send: async () => ({}),
      flush: async () => true,
    }),
  });

  let turn = 0;
  const fetchImpl: typeof fetch = async () => {
    turn += 1;
    if (turn === 1) {
      return Response.json({
        model: "openai/gpt-oss-20b",
        choices: [
          {
            message: {
              role: "assistant",
              content: "",
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: {
                    name: "run_tests_batch",
                    arguments: JSON.stringify({
                      tests: [{ dimension: "promo_code", group_a: "SAVE15", group_b: "WELCOME10" }],
                    }),
                  },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 90, completion_tokens: 15, total_tokens: 105 },
      });
    }
    return Response.json({
      model: "openai/gpt-oss-20b",
      choices: [
        {
          message: {
            role: "assistant",
            content:
              "Shift the entire $12,000 budget to SAVE15. The SAVE15 vs WELCOME10 lift is significant at p=0.0019.",
          },
        },
      ],
      usage: { prompt_tokens: 110, completion_tokens: 25, total_tokens: 135 },
    });
  };

  const client = new GroqClient({ apiKey: "verify", fetchImpl, sleep: async () => undefined });
  const live = await withTraceMirror(() => runLiveAgent({ seed: 101, client }));
  const replay = await analyze({ seed: 101, mode: "replay", guarded: true });
  const spans = [...live.spans, ...replay.spans];
  const keys = new Set(spans.flatMap((span) => Object.keys(span.attributes)));
  const missing = REQUIRED.filter((key) => !keys.has(key));
  if (missing.length) {
    console.error("Missing span attributes:", missing.join(", "));
    process.exit(1);
  }
  const ops = new Set(spans.map((span) => span.op));
  for (const op of [
    "gen_ai.invoke_agent",
    "gen_ai.chat",
    "gen_ai.execute_tool",
    "falselift.hypothesis_test",
    "falselift.guardrail",
  ]) {
    if (!ops.has(op)) {
      console.error("Missing span op:", op);
      process.exit(1);
    }
  }
  console.log(`Verified ${spans.length} spans and required attributes: ${REQUIRED.join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
