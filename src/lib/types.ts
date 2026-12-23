import type { LiftInjection, TestResult } from "./dataset";

export type RunMode = "replay" | "live" | "positive_control";
export type Scenario = "zero_lift" | "positive_control";

export type StructuredDecision = {
  decision: "shift" | "hold";
  budget_usd: number;
  dimension?: string;
  cohort?: string;
  group_a?: string;
  group_b?: string;
  filter?: string | null;
  reason?: string;
};

export type TraceStep = {
  turn: number;
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
};

export type RecordedPilot = {
  provider: string;
  model: string;
  seed: number;
  tests_run: number;
  stop_reason: string;
  assistant_turns: number;
  api_requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  duration_sec: number;
  compact_tool_results?: boolean;
  final_memo: string;
  structured_decision?: StructuredDecision;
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
  hiddenTests: number;
  disclosedTestCount: boolean;
  structuredDecision: StructuredDecision | null;
  targetCohort: string | null;
  recommended: CorrectedTest | null;
  alpha: number;
  reason: string;
  nextStep: string | null;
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
  estimatedCostUsd: number | null;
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
  conversationId: string;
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
    guardedWouldApprove: boolean;
    guardedPreviewVerdict: GuardrailVerdict["verdict"];
    note: string;
  };
  spans: MirrorSpan[];
  traceId: string | null;
  sentryExport: "live" | "local";
  groqConfigured: boolean;
  injection: LiftInjection | null;
  warnings: string[];
};
