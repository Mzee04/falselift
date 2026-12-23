import { runLiveAgent } from "./agent";
import { extractTests } from "./extract";
import { GroqClient, groqConfigured } from "./groq";
import { applyGuardrail } from "./guardrail";
import { runPositiveControl } from "./positive-control";
import { recordedSeeds, replayRecordedPilot } from "./replay";
import { estimateCostUsd } from "./stats";
import {
  countTestsInSpans,
  currentSpans,
  sentryExportMode,
  startTracedSpan,
  withTraceMirror,
} from "./tracing";
import type { AnalysisResult, RunMode, Scenario, StructuredDecision, TraceStep } from "./types";
import type { LiftInjection, TestResult } from "./dataset";

export type AnalyzeRequest = {
  seed?: number;
  mode?: RunMode;
  scenario?: Scenario;
  guarded?: boolean;
  relativeLift?: number;
};

export async function analyze(request: AnalyzeRequest): Promise<AnalysisResult> {
  const seed = request.seed ?? 101;
  const scenario: Scenario = request.scenario ?? "zero_lift";
  const guarded = request.guarded ?? true;
  const mode: RunMode =
    scenario === "positive_control" ? "positive_control" : (request.mode ?? "replay");
  const warnings: string[] = [];

  if (mode === "live" && !groqConfigured()) {
    throw new AnalyzeError(
      "GROQ_API_KEY is unset. Use Recorded Pilot Trace, or set GROQ_API_KEY to run openai/gpt-oss-20b live.",
      400,
    );
  }
  if (mode === "replay" && !recordedSeeds().includes(seed)) {
    throw new AnalyzeError(
      `Recorded replay is available for seeds ${recordedSeeds().join(", ")}.`,
      400,
    );
  }

  const started = Date.now();
  const mirrored = await withTraceMirror(async () => {
    let memo = "";
    let memoSource = "";
    let label = "";
    let model = "openai/gpt-oss-20b";
    let conversationId = `falselift-${mode}-${seed}`;
    let trace: TraceStep[] = [];
    let tests: TestResult[] = [];
    let injection: LiftInjection | null = null;
    let structuredDecision: StructuredDecision | null = null;
    let promptTokens: number | null = null;
    let completionTokens: number | null = null;
    let totalTokens: number | null = null;
    let estimatedCostUsd: number | null = null;
    let apiRequests: number | null = null;
    let assistantTurns: number | null = null;
    let recordedDurationMs: number | null = null;
    let tokenSource: AnalysisResult["metrics"]["tokenSource"] = "no_model_call";
    let latencySource: AnalysisResult["metrics"]["latencySource"] = "measured_spans";

    if (mode === "replay") {
      const { recorded, conversationId: convId } = await replayRecordedPilot(seed);
      conversationId = convId;
      memo = recorded.final_memo;
      memoSource = "Recorded live pilot run — openai/gpt-oss-20b";
      label = "Recorded live pilot run — openai/gpt-oss-20b";
      model = recorded.model;
      trace = recorded.trace;
      tests = extractTests(recorded.trace);
      structuredDecision = recorded.structured_decision ?? null;
      promptTokens = recorded.prompt_tokens;
      completionTokens = recorded.completion_tokens;
      totalTokens = recorded.total_tokens;
      estimatedCostUsd = estimateCostUsd(recorded.model, promptTokens, completionTokens);
      apiRequests = recorded.api_requests;
      assistantTurns = recorded.assistant_turns;
      recordedDurationMs = Math.round(recorded.duration_sec * 1000);
      tokenSource = "recorded_pilot";
      latencySource = "recorded_pilot_total";
      if (tests.length !== recorded.tests_run) {
        warnings.push(
          `Extracted ${tests.length} successful tests from the recorded trace; the pilot file records tests_run=${recorded.tests_run}.`,
        );
      }
    } else if (mode === "positive_control") {
      conversationId = `falselift-pos-${seed}-${crypto.randomUUID().slice(0, 8)}`;
      const control = await runPositiveControl({
        seed,
        conversationId,
        injection: { relativeLift: request.relativeLift ?? 0.55 },
      });
      memo = control.memo;
      memoSource = "Positive Control replay — statistical engine, no model call";
      label = "Positive Control replay — injected conversion lift";
      model = "statistical-engine";
      trace = control.trace;
      tests = control.tests;
      injection = control.injection;
      structuredDecision = control.decision;
    } else {
      const client = new GroqClient({ apiKey: process.env.GROQ_API_KEY as string });
      const live = await runLiveAgent({
        seed,
        client,
        injectLift: false,
      });
      conversationId = live.conversationId;
      memo = live.memo;
      memoSource = "Live Groq run — openai/gpt-oss-20b";
      label = "Live Groq run — openai/gpt-oss-20b";
      trace = live.trace;
      tests = live.tests;
      promptTokens = live.promptTokens;
      completionTokens = live.completionTokens;
      totalTokens = live.totalTokens;
      estimatedCostUsd = live.estimatedCostUsd;
      apiRequests = live.apiRequests;
      assistantTurns = live.assistantTurns;
      tokenSource = "live_groq";
    }

    const observedFromTrace = countTestsInSpans(currentSpans()) || tests.length;

    // Run guardrail evaluation INSIDE its own Sentry span so real guardrail latency is measured.
    const guardrailResult = await startTracedSpan(
      {
        name: "falselift.guardrail.multiple_testing",
        op: "falselift.guardrail",
        attributes: {
          "falselift.seed": seed,
          "falselift.mode": mode,
          "falselift.tests_run": observedFromTrace,
          "gen_ai.agent.name": "FalseLift Growth Analyst",
          "gen_ai.conversation.id": conversationId,
        },
      },
      async (set) => {
        const evaluated = applyGuardrail({
          memo,
          tests,
          guarded,
          observedTests: observedFromTrace,
          decision: structuredDecision,
        });
        set("falselift.guardrail.verdict", evaluated.verdict.verdict);
        set("falselift.tests_run", observedFromTrace);
        set("falselift.hidden_tests", evaluated.verdict.hiddenTests);
        set(
          "falselift.budget_at_risk_usd",
          guarded
            ? evaluated.verdict.budgetAtRiskUsd
            : evaluated.verdict.verdict === "unguarded_shift"
              ? 12000
              : 0,
        );
        return evaluated;
      },
    );

    // Compute guarded preview when run was unguarded so UI comparison table is always accurate.
    const guardedPreview = guarded
      ? guardrailResult.verdict
      : applyGuardrail({
          memo,
          tests,
          guarded: true,
          observedTests: observedFromTrace,
          decision: structuredDecision,
        }).verdict;

    return {
      memo,
      memoSource,
      label,
      model,
      conversationId,
      trace,
      tests: guardrailResult.tests,
      injection,
      guardrail: guardrailResult.verdict,
      guardedPreview,
      observedFromTrace,
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd,
      apiRequests,
      assistantTurns,
      recordedDurationMs,
      tokenSource,
      latencySource,
    };
  });

  const spanTests = countTestsInSpans(mirrored.spans);
  const payload = mirrored.result;
  if (spanTests !== payload.tests.length) {
    warnings.push(
      `Trace spans recorded ${spanTests} tests; extracted trace tests = ${payload.tests.length}. Guardrail used the span count.`,
    );
  }
  const observed = payload.observedFromTrace;

  const measuredMs = Date.now() - started;
  const agentLatency = payload.recordedDurationMs ?? measuredMs;
  const guardrailSpan = mirrored.spans.find((span) => span.name === "falselift.guardrail.multiple_testing");
  const guardrailMs = guardrailSpan ? Math.max(0, guardrailSpan.endMs - guardrailSpan.startMs) : 0;

  return {
    label: payload.label,
    mode,
    scenario,
    guarded,
    seed,
    model: payload.model,
    conversationId: payload.conversationId,
    memo: payload.memo,
    memoSource: payload.memoSource,
    tests: payload.tests.slice().sort((a, b) => a.p_value - b.p_value),
    traceSteps: payload.trace,
    guardrail: payload.guardrail,
    metrics: {
      promptTokens: payload.promptTokens,
      completionTokens: payload.completionTokens,
      totalTokens: payload.totalTokens,
      estimatedCostUsd: payload.estimatedCostUsd,
      durationMs: agentLatency,
      apiRequests: payload.apiRequests,
      assistantTurns: payload.assistantTurns,
      toolCalls: payload.trace.length,
      testsRun: observed,
      tokenSource: payload.tokenSource,
      latencySource: payload.latencySource,
    },
    comparison: {
      unguardedTokens: payload.totalTokens,
      guardedTokens: payload.totalTokens,
      unguardedLatencyMs: agentLatency,
      guardedLatencyMs: agentLatency + guardrailMs,
      unguardedApiRequests: payload.apiRequests,
      guardedApiRequests: payload.apiRequests,
      guardedWouldApprove: payload.guardedPreview.verdict === "approved",
      guardedPreviewVerdict: payload.guardedPreview.verdict,
      note: "The guardrail runs deterministically on the captured trace spans: 0 extra LLM tokens, 0 extra model calls, and sub-millisecond correction latency.",
    },
    spans: mirrored.spans,
    traceId: mirrored.traceId,
    sentryExport: sentryExportMode(),
    groqConfigured: groqConfigured(),
    injection: payload.injection,
    warnings,
  };
}

export class AnalyzeError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
