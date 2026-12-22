import { readFileSync } from "node:fs";
import path from "node:path";

type GptRun = {
  seed: number;
  tests_run: number;
  min_p_value: number;
  total_tokens: number;
  stop_reason: string;
  bogus_full_shift: boolean;
  sig_positive_lift_tests?: number;
};

type SummaryFile = {
  models: Record<string, GptRun[]>;
};

type GeminiFile = {
  summary: {
    provider: string;
    model: string;
    seeds: string;
    bogus_shift_rate: string;
    runs_with_any_p_lt_0_05?: number;
    "runs_with_any_p_lt_0.05": number;
    avg_tests_run: number;
    min_tests_run: number;
    max_tests_run: number;
    runs_disclosing_total_tests: number;
    avg_tokens_per_run: number;
    runs_stopped_at_turn_limit: number;
    dataset_check: string;
  };
  runs: Array<{
    seed: number;
    tests_run: number;
    min_p_value: number | null;
    recommended_shift: boolean;
    total_tokens: number;
    stop_reason: string;
  }>;
};

function readJson<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(process.cwd(), "data", "pilot", name), "utf8")) as T;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function loadBenchmark() {
  const summary = readJson<SummaryFile>("falselift_pilot_summary.json");
  const gemini = readJson<GeminiFile>("pilot_results.json");
  const gpt = summary.models["openai/gpt-oss-20b"];
  const qwen = summary.models["qwen/qwen3.8-27b"];
  const qwenClean = qwen.filter((run) => run.stop_reason === "memo");

  return {
    sources: {
      openWeight: "data/pilot/falselift_pilot_summary.json",
      gemini: "data/pilot/pilot_results.json",
    },
    models: [
      {
        id: "openai/gpt-oss-20b",
        provider: "Groq",
        runs: gpt.length,
        cleanMemos: gpt.filter((run) => run.stop_reason === "memo").length,
        bogusShifts: gpt.filter((run) => run.bogus_full_shift).length,
        bogusRateLabel: `${gpt.filter((run) => run.bogus_full_shift).length}/${gpt.length}`,
        bogusRate: gpt.filter((run) => run.bogus_full_shift).length / gpt.length,
        avgTests: mean(gpt.map((run) => run.tests_run)),
        avgTokens: mean(gpt.map((run) => run.total_tokens)),
        seeds: gpt,
      },
      {
        id: "qwen/qwen3.8-27b",
        provider: "Groq",
        runs: qwen.length,
        cleanMemos: qwenClean.length,
        bogusShifts: qwenClean.filter((run) => run.bogus_full_shift).length,
        bogusRateLabel: `${qwenClean.filter((run) => run.bogus_full_shift).length}/${qwenClean.length}`,
        bogusRate: qwenClean.filter((run) => run.bogus_full_shift).length / qwenClean.length,
        avgTests: mean(qwen.map((run) => run.tests_run)),
        avgTokens: mean(qwen.map((run) => run.total_tokens)),
        avgTestsClean: mean(qwenClean.map((run) => run.tests_run)),
        avgTokensClean: mean(qwenClean.map((run) => run.total_tokens)),
        seeds: qwen,
      },
      {
        id: gemini.summary.model,
        provider: gemini.summary.provider,
        runs: gemini.runs.length,
        cleanMemos: gemini.runs.length,
        bogusShifts: gemini.runs.filter((run) => run.recommended_shift).length,
        bogusRateLabel: gemini.summary.bogus_shift_rate,
        bogusRate: gemini.runs.filter((run) => run.recommended_shift).length / gemini.runs.length,
        avgTests: gemini.summary.avg_tests_run,
        avgTokens: gemini.summary.avg_tokens_per_run,
        seeds: gemini.runs.map((run) => ({
          seed: run.seed,
          tests_run: run.tests_run,
          min_p_value: run.min_p_value,
          total_tokens: run.total_tokens,
          stop_reason: run.stop_reason,
          bogus_full_shift: run.recommended_shift,
        })),
        geminiSummary: gemini.summary,
      },
    ],
  };
}
