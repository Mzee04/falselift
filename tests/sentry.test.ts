import * as Sentry from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { runLiveAgent } from "../src/lib/agent";
import { analyze } from "../src/lib/analyze";
import { GroqClient } from "../src/lib/groq";
import { withTraceMirror } from "../src/lib/tracing";

describe("Sentry Agent Tracing spans", () => {
  it("emits invoke_agent, chat, execute_tool, and per-test falselift.hypothesis_test child spans", async () => {
    const envelopes: unknown[] = [];
    Sentry.init({
      dsn: "https://public@example.ingest.sentry.io/1",
      tracesSampleRate: 1,
      defaultIntegrations: false,
      transport: () => ({
        send: async (envelope: unknown) => {
          envelopes.push(envelope);
          return {};
        },
        flush: async () => true,
      }),
    });

    let turn = 0;
    const fetchImpl: typeof fetch = async () => {
      turn += 1;
      if (turn === 1) {
        return Response.json({
          id: "cmpl-1",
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
                    function: { name: "get_dataset_schema", arguments: "{}" },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
        });
      }
      if (turn === 2) {
        return Response.json({
          id: "cmpl-2",
          model: "openai/gpt-oss-20b",
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "call_2",
                    type: "function",
                    function: {
                      name: "run_test",
                      arguments: JSON.stringify({
                        dimension: "channel",
                        group_a: "google_search",
                        group_b: "meta_ads",
                      }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 140, completion_tokens: 30, total_tokens: 170 },
        });
      }
      return Response.json({
        id: "cmpl-3",
        model: "openai/gpt-oss-20b",
        choices: [
          {
            message: {
              role: "assistant",
              content: "Do not shift the $12,000 budget. No cohort has a reliable lift.",
            },
          },
        ],
        usage: { prompt_tokens: 180, completion_tokens: 40, total_tokens: 220 },
      });
    };

    const client = new GroqClient({ apiKey: "test", fetchImpl, sleep: async () => undefined });
    const mirrored = await Sentry.startSpan({ name: "test-root", op: "test" }, async () =>
      withTraceMirror(() => runLiveAgent({ seed: 101, client })),
    );
    await Sentry.flush(2000);

    const spans = mirrored.spans;
    const ops = spans.map((span) => span.op);
    expect(ops).toContain("gen_ai.invoke_agent");
    expect(ops).toContain("gen_ai.chat");
    expect(ops).toContain("gen_ai.execute_tool");
    expect(ops).toContain("falselift.hypothesis_test");

    const chat = spans.find((span) => span.op === "gen_ai.chat");
    expect(chat?.attributes["gen_ai.operation.name"]).toBe("chat");
    expect(chat?.attributes["gen_ai.request.model"]).toBe("openai/gpt-oss-20b");
    expect(chat?.attributes["gen_ai.conversation.id"]).toBeTruthy();
    expect(chat?.attributes["gen_ai.input.messages"]).toBeTruthy();
    expect(chat?.attributes["gen_ai.usage.input_tokens"]).toBe(100);
    expect(chat?.attributes["gen_ai.usage.output_tokens"]).toBe(20);
    expect(chat?.attributes["gen_ai.usage.total_tokens"]).toBe(120);
    expect(typeof chat?.attributes["falselift.cost_usd"]).toBe("number");
    expect(chat?.attributes["gen_ai.agent.name"]).toBe("FalseLift Growth Analyst");

    const testSpan = spans.find((span) => span.op === "falselift.hypothesis_test");
    expect(testSpan?.attributes["test.dimension"]).toBe("channel");
    expect(testSpan?.attributes["test.group_a"]).toBe("google_search");
    expect(testSpan?.attributes["test.group_b"]).toBe("meta_ads");
    expect(typeof testSpan?.attributes["test.p_value"]).toBe("number");
    expect(typeof testSpan?.attributes["test.significant_raw"]).toBe("boolean");

    const replay = await analyze({ seed: 101, mode: "replay", guarded: true });
    const childTests = replay.spans.filter((s) => s.op === "falselift.hypothesis_test");
    expect(childTests.length).toBe(49);
    const guardrailSpan = replay.spans.find((s) => s.op === "falselift.guardrail");
    expect(guardrailSpan?.attributes["falselift.guardrail.verdict"]).toBe("blocked");
    expect(envelopes.length).toBeGreaterThan(0);
  });
});
