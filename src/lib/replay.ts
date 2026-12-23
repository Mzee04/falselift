import { readFileSync } from "node:fs";
import path from "node:path";
import { extractTests } from "./extract";
import { estimateCostUsd } from "./stats";
import { SYSTEM_PROMPT, USER_PROMPT } from "./tools";
import { emitHypothesisTestSpans, startTracedSpan } from "./tracing";
import type { RecordedPilot, TraceStep } from "./types";

const REPLAY_SEEDS = [101, 102, 103, 105, 106] as const;

export function recordedSeeds(): number[] {
  return [...REPLAY_SEEDS];
}

export function loadRecordedPilot(seed: number): RecordedPilot {
  if (!REPLAY_SEEDS.includes(seed as (typeof REPLAY_SEEDS)[number])) {
    throw new Error(`No recorded openai/gpt-oss-20b bogus-shift trace for seed ${seed}. Available: ${REPLAY_SEEDS.join(", ")}`);
  }
  const file = path.join(process.cwd(), "data", "pilot", `ow_openai_gpt-oss-20b_${seed}.json`);
  return JSON.parse(readFileSync(file, "utf8")) as RecordedPilot;
}

const AGENT_NAME = "FalseLift Growth Analyst";

export async function replayRecordedPilot(
  seed: number,
  conversationId?: string,
): Promise<{ recorded: RecordedPilot; conversationId: string }> {
  const recorded = loadRecordedPilot(seed);
  const convId = conversationId ?? `falselift-replay-${seed}-${crypto.randomUUID().slice(0, 8)}`;
  const totalCost = estimateCostUsd(recorded.model, recorded.prompt_tokens, recorded.completion_tokens) ?? 0;

  // Approximate per-chat split for replay spans (explicitly marked as replay)
  const firstIn = Math.floor(recorded.prompt_tokens * 0.35);
  const firstOut = Math.floor(recorded.completion_tokens * 0.35);
  const secondIn = recorded.prompt_tokens - firstIn;
  const secondOut = recorded.completion_tokens - firstOut;
  const firstCost = estimateCostUsd(recorded.model, firstIn, firstOut) ?? 0;
  const secondCost = estimateCostUsd(recorded.model, secondIn, secondOut) ?? 0;

  await startTracedSpan(
    {
      name: `invoke_agent ${AGENT_NAME}`,
      op: "gen_ai.invoke_agent",
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.provider.name": "groq",
        "gen_ai.request.model": recorded.model,
        "gen_ai.conversation.id": convId,
        "falselift.seed": seed,
        "falselift.mode": "replay",
        "falselift.is_replay": true,
        "falselift.budget_at_risk_usd": 12000,
        "falselift.tests_run": recorded.tests_run,
        "falselift.cost_usd": totalCost,
        "gen_ai.usage.input_tokens": recorded.prompt_tokens,
        "gen_ai.usage.output_tokens": recorded.completion_tokens,
        "gen_ai.usage.total_tokens": recorded.total_tokens,
      },
    },
    async () => {
      await startTracedSpan(
        {
          name: `chat ${recorded.model}`,
          op: "gen_ai.chat",
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "groq",
            "gen_ai.request.model": recorded.model,
            "gen_ai.agent.name": AGENT_NAME,
            "gen_ai.conversation.id": convId,
            "gen_ai.input.messages": JSON.stringify([
              { role: "system", content: SYSTEM_PROMPT.slice(0, 300) },
              { role: "user", content: USER_PROMPT },
            ]),
            "gen_ai.usage.input_tokens": firstIn,
            "gen_ai.usage.output_tokens": firstOut,
            "gen_ai.usage.total_tokens": firstIn + firstOut,
            "falselift.cost_usd": firstCost,
            "falselift.seed": seed,
            "falselift.mode": "replay",
            "falselift.is_replay": true,
            "falselift.token_note":
              "Recorded pilot stored run-level token totals; per-chat replay split is proportional and marked falselift.is_replay=true.",
          },
        },
        async () => undefined,
      );

      for (const step of recorded.trace) {
        await replayTool(step, seed, convId);
      }

      await startTracedSpan(
        {
          name: `chat ${recorded.model}`,
          op: "gen_ai.chat",
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "groq",
            "gen_ai.request.model": recorded.model,
            "gen_ai.agent.name": AGENT_NAME,
            "gen_ai.conversation.id": convId,
            "gen_ai.input.messages": JSON.stringify([
              { role: "user", content: `Synthesize final executive memo after ${recorded.tests_run} tests.` },
            ]),
            "gen_ai.usage.input_tokens": secondIn,
            "gen_ai.usage.output_tokens": secondOut,
            "gen_ai.usage.total_tokens": secondIn + secondOut,
            "falselift.cost_usd": secondCost,
            "falselift.seed": seed,
            "falselift.mode": "replay",
            "falselift.is_replay": true,
          },
        },
        async (set) => {
          set(
            "gen_ai.output.messages",
            JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: recorded.final_memo }] }]),
          );
          set("falselift.memo_turn", recorded.assistant_turns);
        },
      );
    },
  );
  return { recorded, conversationId: convId };
}

async function replayTool(step: TraceStep, seed: number, conversationId: string) {
  const stepTests = extractTests([step]);
  await startTracedSpan(
    {
      name: `execute_tool ${step.tool}`,
      op: "gen_ai.execute_tool",
      attributes: {
        "gen_ai.operation.name": "execute_tool",
        "gen_ai.tool.name": step.tool,
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.conversation.id": conversationId,
        "gen_ai.tool.call.arguments": JSON.stringify(step.args),
        "falselift.seed": seed,
        "falselift.mode": "replay",
        "falselift.is_replay": true,
        "falselift.tests_run": stepTests.length,
      },
    },
    async (set) => {
      set("gen_ai.tool.call.result", JSON.stringify(step.result).slice(0, 4000));
      if (stepTests.length > 0) {
        await emitHypothesisTestSpans(stepTests, {
          seed,
          mode: "replay",
          agentName: AGENT_NAME,
          conversationId,
        });
      }
    },
  );
}
