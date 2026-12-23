import { AsyncLocalStorage } from "node:async_hooks";
import * as Sentry from "@sentry/nextjs";
import type { TestResult } from "./dataset";
import type { MirrorSpan } from "./types";

type SpanAttribute = string | number | boolean;

type TraceStore = {
  spans: MirrorSpan[];
  stack: string[];
  traceId: string | null;
};

const storage = new AsyncLocalStorage<TraceStore>();

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function sentryDsn(): string | undefined {
  return process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;
}

export function sentryExportMode(): "live" | "local" {
  return sentryDsn() ? "live" : "local";
}

let initialized = false;

export function ensureSentry(): void {
  if (initialized) return;
  initialized = true;
  if (Sentry.getClient()) return;
  const dsn = sentryDsn();
  Sentry.init({
    dsn,
    enabled: Boolean(dsn),
    tracesSampleRate: dsn ? 1 : 0,
  });
}

export async function withTraceMirror<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; spans: MirrorSpan[]; traceId: string | null }> {
  ensureSentry();
  const store: TraceStore = { spans: [], stack: [], traceId: null };
  const result = await storage.run(store, fn);
  return { result, spans: store.spans, traceId: store.traceId };
}

export function currentSpans(): MirrorSpan[] {
  return storage.getStore()?.spans ?? [];
}

type SpanOptions = {
  name: string;
  op: string;
  attributes?: Record<string, SpanAttribute | undefined>;
};

export async function startTracedSpan<T>(
  options: SpanOptions,
  fn: (setAttribute: (key: string, value: SpanAttribute) => void) => Promise<T>,
): Promise<T> {
  const store = storage.getStore();
  const startMs = Date.now();
  const localSpanId = randomHex(8);
  const parentSpanId = store?.stack.at(-1) ?? null;
  const attributes: Record<string, SpanAttribute> = {};
  for (const [key, value] of Object.entries(options.attributes ?? {})) {
    if (value !== undefined) attributes[key] = value;
  }

  const setAttribute = (key: string, value: SpanAttribute) => {
    attributes[key] = value;
  };

  const record = (spanId: string, traceId: string, parent: string | null, status: "ok" | "error") => {
    if (!store) return;
    store.traceId = traceId;
    store.spans.push({
      traceId,
      spanId,
      parentSpanId: parent,
      name: options.name,
      op: options.op,
      startMs,
      endMs: Date.now(),
      status,
      attributes: { ...attributes },
    });
  };

  const parentBefore = Sentry.getActiveSpan()?.spanContext();
  store?.stack.push(localSpanId);
  try {
    return await Sentry.startSpan(
      {
        name: options.name,
        op: options.op,
        attributes,
      },
      async (span) => {
        const ctx = span.spanContext();
        const spanId = ctx.spanId && ctx.spanId !== "0000000000000000" ? ctx.spanId : localSpanId;
        const traceId =
          ctx.traceId && ctx.traceId !== "00000000000000000000000000000000"
            ? ctx.traceId
            : store?.traceId || randomHex(16);
        const parent =
          parentBefore?.spanId && parentBefore.spanId !== "0000000000000000"
            ? parentBefore.spanId
            : parentSpanId;
        if (store) store.stack[store.stack.length - 1] = spanId;
        try {
          const value = await fn((key, attr) => {
            setAttribute(key, attr);
            span.setAttribute(key, attr);
          });
          for (const [key, attr] of Object.entries(attributes)) span.setAttribute(key, attr);
          record(spanId, traceId, parent, "ok");
          return value;
        } catch (error) {
          span.setStatus({ code: 2, message: "internal_error" });
          span.setAttribute("error.type", error instanceof Error ? error.name : "Error");
          record(spanId, traceId, parent, "error");
          throw error;
        }
      },
    );
  } finally {
    store?.stack.pop();
  }
}

/**
 * Emits one Sentry child span per statistical hypothesis test so each individual
 * test (dimension, cohorts, p-value, lift, raw significance) is visible in the trace waterfall.
 */
export async function emitHypothesisTestSpans(
  tests: TestResult[],
  meta: {
    seed: number;
    mode: string;
    agentName: string;
    conversationId: string;
  },
): Promise<void> {
  for (const test of tests) {
    const flt = test.filter ? ` [${test.filter}]` : "";
    await startTracedSpan(
      {
        name: `hypothesis_test ${test.dimension}${flt}: ${test.group_a} vs ${test.group_b}`,
        op: "falselift.hypothesis_test",
        attributes: {
          "gen_ai.agent.name": meta.agentName,
          "gen_ai.conversation.id": meta.conversationId,
          "falselift.seed": meta.seed,
          "falselift.mode": meta.mode,
          "test.dimension": test.dimension,
          "test.group_a": test.group_a,
          "test.group_b": test.group_b,
          "test.filter": test.filter ?? "none",
          "test.p_value": test.p_value,
          "test.lift_pct": test.lift_pct ?? 0,
          "test.significant_raw": test.p_value < 0.05,
        },
      },
      async () => undefined,
    );
  }
}

export function countTestsInSpans(spans: MirrorSpan[]): number {
  const childTests = spans.filter((span) => span.op === "falselift.hypothesis_test").length;
  if (childTests > 0) return childTests;

  let total = 0;
  for (const span of spans) {
    if (span.op !== "gen_ai.execute_tool") continue;
    const tool = span.attributes["gen_ai.tool.name"];
    if (tool === "run_test" || tool === "run_tests_batch") {
      const n = span.attributes["falselift.tests_run"];
      total += typeof n === "number" ? n : 0;
    }
  }
  return total;
}
