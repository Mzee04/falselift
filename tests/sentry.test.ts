import { describe, expect, it } from "vitest";
import * as Sentry from "@sentry/nextjs";
import { runLiveAgent } from "../src/lib/agent";
import { GroqClient } from "../src/lib/groq";
import { withTraceMirror } from "../src/lib/tracing";

describe("Sentry agent spans", () => {
  it("emits gen_ai spans with model, tool, and token attributes", async () => {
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
                    id: "call_schema",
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
                    id: "call_test",
                    type: "function",
                    function: {
                      name: "run_test",
                      arguments: JSON.stringify({
                        dimension: "channel",
                        group_a: "email",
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

    const chat = spans.find((span) => span.op === "gen_ai.chat");
    expect(chat?.attributes["gen_ai.operation.name"]).toBe("chat");
    expect(chat?.attributes["gen_ai.request.model"]).toBe("openai/gpt-oss-20b");
    expect(chat?.attributes["gen_ai.usage.input_tokens"]).toBe(100);
    expect(chat?.attributes["gen_ai.usage.output_tokens"]).toBe(20);
    expect(chat?.attributes["gen_ai.usage.total_tokens"]).toBe(120);
    expect(chat?.attributes["gen_ai.agent.name"]).toBe("FalseLift Growth Analyst");

    const tool = spans.find((span) => span.attributes["gen_ai.tool.name"] === "run_test");
    expect(tool?.attributes["gen_ai.operation.name"]).toBe("execute_tool");
    expect(tool?.attributes["falselift.tests_run"]).toBe(1);
    expect(envelopes.length).toBeGreaterThan(0);
  });
});
