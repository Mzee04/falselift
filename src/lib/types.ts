import type { TestResult } from "./dataset";
import type { LiftInjection } from "./dataset";

export type RunMode = "replay" | "live" | "positive_control";
export type Scenario = "zero_lift" | "positive_control";

export type TraceStep = {
  turn: number;
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
};

export type RecordedPilot = {
  seed: number;
  model: string;
  provider: string;
  tests_run: number;
  tool_calls: number;
  batch_calls: number;
  min_p_value: number;
  sig_tests_returned: number;
  sig_positive_lift_tests: number;
  assistant_turns: number;
  api_requests: number;
  stop_reason: string;
  error: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  duration_sec: number;
  compact_tool_results?: boolean;
  final_memo: string;
  trace: TraceStep[];
};

export type CorrectedTest = TestResult & {
  bonferroni_p: number;
  bh_q: number;
  nominally_significant: boolean;
  survives_correction: boolean;
  lucky_fluke: boolean;
};

export type GuardrailVerdict = {
  verdict: "blocked" | "approved" | "no_shift" | "unguarded_shift" | "unguarded_hold";
  guarded: boolean;
  testsRun: number;
  citedTests: number;
  disclosedTestCount: boolean;
  recommended: CorrectedTest | null;
  alpha: number;
  reason: string;
  budgetAtRiskUsd: number;
  budgetSavedUsd: number;
  rewrite: string;
};

export type MirrorSpan = {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  op: string;
  startMs: number;
  endMs: number;
  status: "ok" | "error";
  attributes: Record<string, string | number | boolean>;
};

export type RunMetrics = {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  durationMs: number;
  apiRequests: number | null;
  assistantTurns: number | null;
  toolCalls: number;
  testsRun: number;
  tokenSource: "recorded_pilot" | "live_groq" | "no_model_call";
  latencySource: "recorded_pilot_total" | "measured_spans";
};

export type AnalysisResult = {
  label: string;
  mode: RunMode;
  scenario: Scenario;
  guarded: boolean;
  seed: number;
  model: string;
  memo: string;
  memoSource: string;
  tests: CorrectedTest[];
  traceSteps: TraceStep[];
  guardrail: GuardrailVerdict;
  metrics: RunMetrics;
  comparison: {
    unguardedTokens: number | null;
    guardedTokens: number | null;
    unguardedLatencyMs: number;
    guardedLatencyMs: number;
    unguardedApiRequests: number | null;
    guardedApiRequests: number | null;
    note: string;
  };
  spans: MirrorSpan[];
  traceId: string | null;
  sentryExport: "live" | "local";
  groqConfigured: boolean;
  injection: LiftInjection | null;
  warnings: string[];
};
