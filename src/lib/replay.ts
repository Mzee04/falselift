import { readFileSync } from "node:fs";
import path from "node:path";
import { extractTests } from "./extract";
import { startTracedSpan } from "./tracing";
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

export async function replayRecordedPilot(seed: number): Promise<RecordedPilot> {
  const recorded = loadRecordedPilot(seed);
  await startTracedSpan(
    {
      name: `invoke_agent ${AGENT_NAME}`,
      op: "gen_ai.invoke_agent",
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.provider.name": "groq",
        "gen_ai.request.model": recorded.model,
        "falselift.seed": seed,
        "falselift.mode": "replay",
        "falselift.budget_at_risk_usd": 12000,
        "falselift.tests_run": recorded.tests_run,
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
            "falselift.seed": seed,
            "falselift.mode": "replay",
          },
        },
        async (set) => {
          set(
            "falselift.token_note",
            "Recorded pilot stored run-level token totals on the agent span. Per-call usage was not in the capture.",
          );
        },
      );

      for (const step of recorded.trace) {
        await replayTool(step, seed);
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
            "falselift.seed": seed,
            "falselift.mode": "replay",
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
  return recorded;
}

async function replayTool(step: TraceStep, seed: number) {
  const testsAdded = countStepTests(step);
  await startTracedSpan(
    {
      name: `execute_tool ${step.tool}`,
      op: "gen_ai.execute_tool",
      attributes: {
        "gen_ai.operation.name": "execute_tool",
        "gen_ai.tool.name": step.tool,
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.tool.call.arguments": JSON.stringify(step.args),
        "falselift.seed": seed,
        "falselift.mode": "replay",
        "falselift.tests_run": testsAdded,
      },
    },
    async (set) => {
      set("gen_ai.tool.call.result", JSON.stringify(step.result).slice(0, 4000));
    },
  );
}

function countStepTests(step: TraceStep): number {
  return extractTests([step]).length;
}
