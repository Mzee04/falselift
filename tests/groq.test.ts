import { describe, expect, it } from "vitest";
import { compactTest } from "../src/lib/compact";
import { GroqClient, GROQ_URL } from "../src/lib/groq";

describe("Groq client contract", () => {
  it("formats compact tool results", () => {
    expect(
      compactTest({
        dimension: "channel",
        group_a: "email",
        group_b: "meta_ads",
        filter: null,
        n_a: 10,
        n_b: 12,
        conv_a: 0.04,
        conv_b: 0.03,
        lift_pct: 33.33,
        z_stat: 1.2,
        p_value: 0.22,
      }),
    ).toBe("channel: email vs meta_ads | n 10/12 | conv 0.04/0.03 | lift 33.33% | p=0.22");
  });

  it("sends include_reasoning false and retries 429 and tool_use_failed", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    let n = 0;
    const fetchImpl: typeof fetch = async (url, init) => {
      n += 1;
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url: String(url), body });
      if (n === 1) {
        return new Response("rate limited", { status: 429, headers: { "retry-after": "0" } });
      }
      if (n === 2) {
        return new Response(JSON.stringify({ error: { code: "tool_use_failed" } }), { status: 400 });
      }
      return new Response(
        JSON.stringify({
          id: "chatcmpl-test",
          model: "openai/gpt-oss-20b",
          choices: [{ message: { role: "assistant", content: "memo", tool_calls: [] } }],
          usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
        }),
        { status: 200, headers: { "x-ratelimit-remaining-tokens": "7000" } },
      );
    };

    const client = new GroqClient({
      apiKey: "test-key",
      fetchImpl,
      sleep: async () => undefined,
    });
    const response = await client.chat([{ role: "user", content: "hi" }], []);
    expect(response.usage?.total_tokens).toBe(18);
    expect(calls).toHaveLength(3);
    expect(calls[0].url).toBe(GROQ_URL);
    expect(calls[0].body.include_reasoning).toBe(false);
    expect(calls[0].body.model).toBe("openai/gpt-oss-20b");
    expect(calls[0].body.max_completion_tokens).toBe(2048);
  });
});
