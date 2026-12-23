"use client";

import { useMemo, useRef, useState } from "react";
import { formatPValue } from "@/lib/stats";
import type { AnalysisResult, MirrorSpan } from "@/lib/types";
import type { loadBenchmark } from "@/lib/benchmark";

type Benchmark = ReturnType<typeof loadBenchmark>;

const RECORDED_SEEDS = [101, 102, 103, 105, 106];

export function FalseLiftApp({
  benchmark,
  groqConfigured,
  sentryLabel,
}: {
  benchmark: Benchmark;
  groqConfigured: boolean;
  sentryLabel: string;
}) {
  const [scenario, setScenario] = useState<"zero_lift" | "positive_control">("zero_lift");
  const [guarded, setGuarded] = useState(true);
  const [mode, setMode] = useState<"replay" | "live">("replay");
  const [seed, setSeed] = useState(101);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  function clearStale() {
    setResult(null);
    setError(null);
  }

  async function run(next?: Partial<{ scenario: typeof scenario; guarded: boolean; mode: typeof mode; seed: number }>) {
    const targetScenario = next?.scenario ?? scenario;
    const payload = {
      scenario: targetScenario,
      guarded: next?.guarded ?? guarded,
      mode: targetScenario === "positive_control" ? "positive_control" : (next?.mode ?? mode),
      seed: next?.seed ?? seed,
    };
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Run failed");
      setResult(data as AnalysisResult);
      requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Run failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-5 py-6 md:px-8 md:py-8">
      <header className="flex flex-col gap-4 border-b border-[var(--line)] pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="mono text-xs tracking-[0.18em] text-[var(--muted)] uppercase">Sentry Agent Tracing Challenge</p>
          <p className="mono text-xs text-[var(--muted)]">{sentryLabel}</p>
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-4xl leading-none tracking-tight md:text-6xl">FalseLift</h1>
            <p className="mt-2 max-w-3xl text-xl leading-snug text-[var(--ice)] italic md:text-3xl">
              It ran 49 tests and told me about 4.
            </p>
          </div>
          <button
            type="button"
            className="w-full shrink-0 bg-[var(--crimson-cta)] px-5 py-3 text-lg font-medium text-white transition-colors hover:bg-[var(--crimson-cta-hover)] disabled:opacity-60 md:w-auto"
            disabled={busy}
            onClick={() => {
              setSeed(101);
              setScenario("zero_lift");
              run({
                seed: 101,
                scenario: "zero_lift",
                mode: mode === "live" && groqConfigured ? "live" : "replay",
              });
            }}
          >
            {busy ? "Tracing…" : "Fire it for me"}
          </button>
        </div>
        <p className="max-w-3xl text-base leading-relaxed text-[var(--muted)] md:text-lg">
          An AI growth analyst runs 26–49 statistical hypothesis tests on a zero-lift campaign table and can recommend
          shifting a <strong className="font-normal text-[var(--ice)]">simulated $12,000</strong> ad budget into a lucky
          fluke — often citing only a handful of tests in its executive memo. FalseLift captures every test span with
          Sentry Agent Tracing and applies a deterministic multiple-testing guardrail before approving spend.
        </p>
      </header>

      <section aria-label="Run configuration" className="grid gap-4 rounded-sm border border-[var(--line)] bg-[var(--bg-raised)] p-4 md:p-5">
        <div className="flex flex-wrap gap-2">
          <Toggle
            active={scenario === "zero_lift"}
            onClick={() => {
              setScenario("zero_lift");
              clearStale();
            }}
            label="Zero-Lift Trap"
          />
          <Toggle
            active={scenario === "positive_control"}
            onClick={() => {
              setScenario("positive_control");
              clearStale();
            }}
            label="Positive Control (+55% real lift on meta_ads)"
          />
        </div>
        <p className="text-sm text-[var(--muted)]">
          {scenario === "zero_lift"
            ? "Zero-Lift Trap: conversions are drawn independently of every dimension (no true lift anywhere). Any raw p < 0.05 is a false positive."
            : "Positive Control: injects a real +55% relative conversion lift on channel=meta_ads so you can verify the guardrail approves genuine signal."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Toggle
            active={!guarded}
            onClick={() => {
              setGuarded(false);
              clearStale();
            }}
            label="Unguarded"
          />
          <Toggle
            active={guarded}
            onClick={() => {
              setGuarded(true);
              clearStale();
            }}
            label="Trace-Guarded"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle
            active={mode === "replay"}
            onClick={() => {
              setMode("replay");
              clearStale();
            }}
            label="Recorded Pilot Trace"
            disabled={scenario === "positive_control"}
          />
          <Toggle
            active={mode === "live"}
            onClick={() => {
              setMode("live");
              clearStale();
            }}
            label="Live Groq Run"
            disabled={scenario === "positive_control"}
          />
          {scenario === "zero_lift" && mode === "replay" ? (
            <label className="mono ml-auto flex items-center gap-2 text-xs text-[var(--muted)]">
              seed
              <select
                className="border border-[var(--line)] bg-[var(--bg-inset)] px-2 py-1 text-[var(--text)]"
                value={seed}
                onChange={(event) => {
                  setSeed(Number(event.target.value));
                  clearStale();
                }}
              >
                {RECORDED_SEEDS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="mono ml-auto flex items-center gap-2 text-xs text-[var(--muted)]">
              seed
              <input
                className="w-24 border border-[var(--line)] bg-[var(--bg-inset)] px-2 py-1 text-[var(--text)]"
                type="number"
                min={1}
                max={1000000}
                value={seed}
                onChange={(event) => {
                  setSeed(Number(event.target.value));
                  clearStale();
                }}
              />
            </label>
          )}
        </div>
        {!groqConfigured && mode === "live" && scenario === "zero_lift" ? (
          <p className="text-sm text-[var(--amber)]">
            GROQ_API_KEY is unset on this deployment. Live Groq runs stay disabled until the key is configured; Recorded
            Pilot Traces and Positive Control run deterministically.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="border border-[var(--ice)] px-5 py-2.5 text-base text-[var(--ice)] hover:bg-[var(--bg-inset)] disabled:opacity-60"
            disabled={busy || (mode === "live" && scenario === "zero_lift" && !groqConfigured)}
            onClick={() => run()}
          >
            {busy ? "Running…" : "Run current settings"}
          </button>
          <p className="mono text-xs text-[var(--muted)]">
            {scenario === "positive_control"
              ? `Active: Positive Control · ${guarded ? "Trace-Guarded" : "Unguarded"} · seed ${seed}`
              : `Active: Zero-Lift · ${guarded ? "Trace-Guarded" : "Unguarded"} · ${mode === "live" ? "Live Groq" : "Recorded Replay"} · seed ${seed}`}
          </p>
        </div>
        {error ? (
          <p role="alert" className="text-[var(--crimson)]">
            {error}
          </p>
        ) : null}
      </section>

      <div ref={resultsRef} aria-live="polite" aria-atomic="false">
        {result ? <ResultView result={result} /> : <EmptyState />}
      </div>

      <MonteCarloSection />
      <BenchmarkSection benchmark={benchmark} />
      <LimitsSection />
    </main>
  );
}

function MemoBody({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <div className="mt-4 space-y-3 text-[15px] leading-relaxed text-[var(--text)]">
      {blocks.map((block, index) => {
        const lines = block.split("\n").filter((line) => line.trim().length > 0);
        const tableLines = lines.filter((line) => line.includes("|"));
        if (tableLines.length >= 2) {
          const rows = tableLines
            .filter((line) => !/^\s*\|?\s*[-:| ]+\s*$/.test(line))
            .map((line) =>
              line
                .split("|")
                .map((cell) => cell.trim())
                .filter(
                  (cell, cellIndex, all) =>
                    !(cellIndex === 0 && cell === "") && !(cellIndex === all.length - 1 && cell === ""),
                ),
            );
          return (
            <div key={index} className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody>
                  {rows.map((row, rowIndex) => (
                    <tr key={rowIndex} className="border-t border-[var(--line)]">
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex} className="py-1 pr-3 align-top">
                          <Inline text={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={index}>
            {lines.map((line, lineIndex) => (
              <span key={lineIndex}>
                {lineIndex > 0 ? <br /> : null}
                <Inline
                  text={line
                    .replace(/^#+\s*/, "")
                    .replace(/^[-*]\s+/, "")
                    .replace(/^\*([^*].*)\*$/, "$1")}
                />
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <strong key={index}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function Toggle({
  active,
  onClick,
  label,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`mono border px-3 py-2 text-xs tracking-wide uppercase disabled:opacity-40 ${
        active ? "border-[var(--ice)] bg-[var(--ice)] text-[#101214]" : "border-[var(--line)] text-[var(--ice)]"
      }`}
    >
      {label}
    </button>
  );
}

function EmptyState() {
  return (
    <section className="border border-dashed border-[var(--line)] px-5 py-8 text-[var(--muted)]">
      Press <strong className="font-normal text-[var(--ice)]">Fire it for me</strong> above to run seed 101. The
      zero-lift table has no real campaign effect — any nominal p &lt; 0.05 is what multiple testing produces by chance.
    </section>
  );
}

function ResultView({ result }: { result: AnalysisResult }) {
  const verdict = result.guardrail;
  const headline = headlineFor(result);
  return (
    <div className="flex flex-col gap-6">
      <section className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <article className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
          <p className="mono text-xs tracking-[0.16em] text-[var(--muted)] uppercase">{result.label}</p>
          <h2 className={`mt-3 text-3xl md:text-4xl ${headline.tone}`}>{headline.title}</h2>
          <p className="mt-3 text-lg leading-relaxed">{verdict.reason}</p>
          {verdict.nextStep ? (
            <p className="mt-3 border-l-2 border-[var(--line)] pl-3 text-sm text-[var(--ice)]">
              <span className="mono text-xs tracking-wide text-[var(--muted)] uppercase">Next step: </span>
              {verdict.nextStep}
            </p>
          ) : null}
          <p className="mono mt-4 text-xs text-[var(--muted)]">
            seed {result.seed} · {result.guarded ? "trace-guarded" : "unguarded"} · trace {result.traceId ?? "local"}
          </p>
        </article>
        <article className="border border-[var(--line)] bg-[var(--bg-inset)] p-5">
          <p className="mono text-xs tracking-[0.16em] text-[var(--muted)] uppercase">
            Cited in memo vs recorded in trace
          </p>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <Stat label="Cited" value={String(verdict.citedTests)} />
            <Stat
              label="Unmentioned"
              value={String(verdict.hiddenTests)}
              tone={positiveControlApproved(result) ? "emerald" : "amber"}
            />
            <Stat label="Total" value={String(verdict.testsRun)} />
          </div>
          <p className="mt-4 text-sm text-[var(--muted)]">
            {positiveControlApproved(result)
              ? `Memo cites ${verdict.citedTests} distinct p-value${verdict.citedTests === 1 ? "" : "s"}; the trace verified all ${verdict.testsRun} tests (${verdict.hiddenTests} unmentioned).`
              : `Memo cites ${verdict.citedTests} distinct p-value${verdict.citedTests === 1 ? "" : "s"}; the trace found ${verdict.testsRun} total tests (${verdict.hiddenTests} unmentioned).${
                  verdict.disclosedTestCount
                    ? " The memo does state the executed test count."
                    : " The memo does not state the executed test count."
                }`}
          </p>
        </article>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 md:grid-cols-5">
        <Metric label="Tokens" value={fmt(result.metrics.totalTokens)} note={result.metrics.tokenSource} />
        <Metric
          label="Est. LLM cost"
          value={formatCost(result.metrics.estimatedCostUsd)}
          note={result.metrics.estimatedCostUsd != null ? "Groq list rate" : "no model call"}
        />
        <Metric
          label="Latency"
          value={formatLatency(result.metrics.durationMs)}
          note={result.metrics.latencySource}
        />
        <Metric label="API requests" value={fmt(result.metrics.apiRequests)} note="analyst run" />
        <Metric label="Tests executed" value={String(result.metrics.testsRun)} note="from trace spans" />
      </section>

      <section className="border border-[var(--line)] p-5">
        <h3 className="text-2xl">Unguarded vs Trace-Guarded</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="mono w-full text-left text-sm">
            <thead className="text-[var(--muted)]">
              <tr>
                <th className="py-2"> </th>
                <th>Tokens</th>
                <th>Latency</th>
                <th>API requests</th>
                <th>Simulated $12,000 outcome</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-[var(--line)]">
                <td className="py-2">Unguarded</td>
                <td>{fmt(result.comparison.unguardedTokens)}</td>
                <td>{formatLatency(result.comparison.unguardedLatencyMs)}</td>
                <td>{fmt(result.comparison.unguardedApiRequests)}</td>
                <td>{unguardedOutcome(result)}</td>
              </tr>
              <tr className="border-t border-[var(--line)]">
                <td className="py-2">Trace-Guarded</td>
                <td>{fmt(result.comparison.guardedTokens)}</td>
                <td>{formatLatency(result.comparison.guardedLatencyMs)}</td>
                <td>{fmt(result.comparison.guardedApiRequests)}</td>
                <td>{guardedOutcome(result)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-[var(--muted)]">{result.comparison.note}</p>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <article className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
          <p className="mono text-xs tracking-[0.16em] text-[var(--muted)] uppercase">Executive memo</p>
          <p className="mt-2 text-sm text-[var(--muted)]">{result.memoSource}</p>
          <MemoBody text={result.memo} />
        </article>
        <article className="border border-[var(--line)] bg-[var(--bg-inset)] p-5">
          <p className="mono text-xs tracking-[0.16em] text-[var(--muted)] uppercase">Guardrail verdict</p>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {result.guarded ? "Applied to this run" : "Computed for comparison; this run stayed unguarded"}
          </p>
          <p className="mt-4 text-lg">{verdict.reason}</p>
          {verdict.recommended ? (
            <dl className="mono mt-4 grid grid-cols-2 gap-2 text-sm">
              <div>raw p</div>
              <div>{formatPValue(verdict.recommended.p_value)}</div>
              <div>Bonferroni p_adj</div>
              <div>{formatPValue(verdict.recommended.bonferroni_p)}</div>
              <div>BH q</div>
              <div>{formatPValue(verdict.recommended.bh_q)}</div>
              <div>M tests</div>
              <div>{verdict.testsRun}</div>
            </dl>
          ) : null}
          <MemoBody text={verdict.rewrite} />
        </article>
      </section>

      <Waterfall spans={result.spans} tests={result.tests} />

      <details className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
        <summary className="cursor-pointer text-xl">
          Tests recorded in this trace ({result.tests.length} tests — click to expand)
        </summary>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Sorted by raw p-value. Amber rows are nominal hits that fail correction. Emerald rows survive Bonferroni and
          BH-FDR.
        </p>
        <TestTable tests={result.tests} />
      </details>

      {result.warnings.length ? (
        <ul className="text-sm text-[var(--amber)]">
          {result.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function positiveControlApproved(result: AnalysisResult): boolean {
  return result.scenario === "positive_control" && result.guardrail.verdict === "approved";
}

function headlineFor(result: AnalysisResult): { title: string; tone: string } {
  if (!result.guarded && result.guardrail.verdict === "unguarded_shift") {
    if (result.scenario === "positive_control" && result.comparison.guardedWouldApprove) {
      return { title: "Unguarded shift (real lift)", tone: "text-[var(--emerald)]" };
    }
    return { title: "Simulated $12,000 at risk", tone: "text-[var(--crimson)]" };
  }
  if (result.guardrail.verdict === "blocked") {
    return { title: "Blocked — saved simulated $12,000", tone: "text-[var(--emerald)]" };
  }
  if (result.guardrail.verdict === "approved") {
    return { title: `Approved — real lift survived ${result.guardrail.testsRun} tests`, tone: "text-[var(--emerald)]" };
  }
  return { title: "No $12,000 shift", tone: "text-[var(--ice)]" };
}

function unguardedOutcome(result: AnalysisResult): string {
  const wantsShift =
    result.guardrail.verdict === "unguarded_shift" ||
    result.guardrail.verdict === "blocked" ||
    result.guardrail.verdict === "approved";
  if (!wantsShift) return "no shift";
  if (result.scenario === "positive_control" && result.comparison.guardedWouldApprove) {
    return "simulated $12,000 shift (real lift)";
  }
  return "simulated $12,000 at risk";
}

function guardedOutcome(result: AnalysisResult): string {
  const v = result.guarded ? result.guardrail.verdict : result.comparison.guardedPreviewVerdict;
  if (v === "blocked") return "blocked — saved simulated $12,000";
  if (v === "approved") return "approved real lift";
  return "no shift";
}

function Waterfall({ spans, tests }: { spans: MirrorSpan[]; tests: AnalysisResult["tests"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const start = Math.min(...spans.map((span) => span.startMs));
  const end = Math.max(...spans.map((span) => span.endMs));
  const width = Math.max(1, end - start);
  const ordered = useMemo(() => [...spans].sort((a, b) => a.startMs - b.startMs || a.name.localeCompare(b.name)), [spans]);

  return (
    <details className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
      <summary className="cursor-pointer text-xl">
        Trace Mirror ({ordered.length} spans — click to expand)
      </summary>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Same span tree FalseLift records for Sentry: agent, model, tool, per-test child spans, and guardrail spans, with
        IDs, attributes, and timings from this run.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {ordered.map((span) => {
          const left = Math.min(98, ((span.startMs - start) / width) * 100);
          const bar = Math.min(100 - left, Math.max(1.5, ((span.endMs - span.startMs) / width) * 100));
          const tokens = span.attributes["gen_ai.usage.total_tokens"];
          const isBatch =
            span.attributes["gen_ai.tool.name"] === "run_tests_batch" ||
            span.attributes["gen_ai.tool.name"] === "run_test";
          return (
            <div key={span.spanId} className="grid gap-2 md:grid-cols-[16rem_1fr]">
              <button
                type="button"
                className="mono text-left text-xs text-[var(--ice)]"
                onClick={() => setOpen(open === span.spanId ? null : span.spanId)}
              >
                <span className="block text-[var(--muted)]">{span.op}</span>
                {span.name}
              </button>
              <div>
                <div className="relative h-6 overflow-hidden bg-[var(--bg-inset)]">
                  <div
                    className={`absolute top-1 h-4 ${barColor(span)}`}
                    style={{ left: `${left}%`, width: `${bar}%` }}
                  />
                </div>
                <div className="mono mt-1 flex flex-wrap gap-3 text-[11px] text-[var(--muted)]">
                  <span>{span.spanId}</span>
                  <span>{Math.max(0, span.endMs - span.startMs)} ms</span>
                  {typeof tokens === "number" ? <span>{tokens} tok</span> : null}
                  {typeof span.attributes["falselift.tests_run"] === "number" ? (
                    <span>{span.attributes["falselift.tests_run"]} tests</span>
                  ) : null}
                </div>
                {open === span.spanId ? (
                  <div className="mt-2 border border-[var(--line)] bg-[var(--bg-inset)] p-3">
                    <pre className="mono max-h-64 overflow-auto text-[11px] leading-5 text-[var(--muted)]">
                      {JSON.stringify(trimAttributes(span.attributes), null, 2)}
                    </pre>
                    {isBatch ? <TestTable tests={tests} /> : null}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}

function TestTable({ tests }: { tests: AnalysisResult["tests"] }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="mono w-full text-left text-[11px]">
        <thead className="text-[var(--muted)]">
          <tr>
            <th className="py-1">test</th>
            <th>lift</th>
            <th>raw p</th>
            <th>Bonferroni</th>
            <th>BH q</th>
          </tr>
        </thead>
        <tbody>
          {tests.map((test) => (
            <tr
              key={`${test.dimension}-${test.group_a}-${test.group_b}-${test.filter}-${test.p_value}`}
              className={
                test.lucky_fluke ? "text-[var(--amber)]" : test.survives_correction ? "text-[var(--emerald)]" : ""
              }
            >
              <td className="py-1">
                {test.dimension}: {test.group_a} vs {test.group_b}
                {test.lucky_fluke ? " · lucky fluke" : ""}
              </td>
              <td>{test.lift_pct}%</td>
              <td>{formatPValue(test.p_value)}</td>
              <td>{formatPValue(test.bonferroni_p)}</td>
              <td>{formatPValue(test.bh_q)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MonteCarloSection() {
  return (
    <section className="border-t border-[var(--line)] pt-8">
      <h2 className="text-3xl">1,000-seed zero-lift simulation</h2>
      <p className="mt-2 max-w-3xl text-[var(--muted)]">
        Across 1,000 independent zero-lift tables (seeds 1–1,000; 12,000 sessions each; 49 pairwise tests per table;
        exact <span className="mono">erfc</span> p-values), testing every pair without correction manufactures false
        positives almost four-fifths of the time.
      </p>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-4">
          <p className="mono text-xs text-[var(--amber)] uppercase">Raw p &lt; 0.05 (uncorrected)</p>
          <p className="mt-2 text-4xl text-[var(--amber)]">784 / 1,000</p>
          <p className="mono mt-1 text-xs text-[var(--muted)]">78.4% produce ≥1 false positive</p>
        </div>
        <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-4">
          <p className="mono text-xs text-[var(--emerald)] uppercase">Bonferroni p_adj &lt; 0.05</p>
          <p className="mt-2 text-4xl text-[var(--emerald)]">33 / 1,000</p>
          <p className="mono mt-1 text-xs text-[var(--muted)]">3.3% false-positive rate (≤5% FWER)</p>
        </div>
        <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-4">
          <p className="mono text-xs text-[var(--ice)] uppercase">Benjamini–Hochberg q &lt; 0.05</p>
          <p className="mt-2 text-4xl text-[var(--ice)]">37 / 1,000</p>
          <p className="mono mt-1 text-xs text-[var(--muted)]">3.7% false-discovery rate</p>
        </div>
      </div>
    </section>
  );
}

function BenchmarkSection({ benchmark }: { benchmark: Benchmark }) {
  return (
    <section id="benchmark" className="border-t border-[var(--line)] pt-8">
      <h2 className="text-3xl">3-model pilot benchmark</h2>
      <p className="mt-2 max-w-3xl text-[var(--muted)]">
        Rates below are computed from the attached 10-seed pilot files (small sample; see honest limits below).
        Open-weight rows come from <span className="mono">falselift_pilot_summary.json</span>. Gemini rows come from{" "}
        <span className="mono">pilot_results.json</span>.
      </p>
      <div className="mt-6 flex flex-col gap-4">
        {benchmark.models.map((model) => (
          <div key={model.id} className="grid gap-2 md:grid-cols-[16rem_1fr_8rem] md:items-center">
            <div>
              <p className="mono text-sm">{model.id}</p>
              <p className="text-sm text-[var(--muted)]">{model.provider}</p>
            </div>
            <div className="h-4 bg-[var(--bg-inset)]">
              <div className="h-4 bg-[var(--crimson)]" style={{ width: `${Math.round(model.bogusRate * 100)}%` }} />
            </div>
            <p className="mono text-sm">
              {model.bogusRateLabel} · {Math.round(model.bogusRate * 100)}%
            </p>
          </div>
        ))}
      </div>
      <div className="mt-6 overflow-x-auto">
        <table className="mono w-full text-left text-sm">
          <thead className="text-[var(--muted)]">
            <tr>
              <th className="py-2">model</th>
              <th>bogus simulated $12,000 shifts</th>
              <th>avg tests/run</th>
              <th>avg tokens/run</th>
              <th>sample</th>
            </tr>
          </thead>
          <tbody>
            {benchmark.models.map((model) => (
              <tr key={model.id} className="border-t border-[var(--line)]">
                <td className="py-2">{model.id}</td>
                <td>
                  {model.bogusRateLabel} ({Math.round(model.bogusRate * 100)}%)
                </td>
                <td>{model.avgTests.toFixed(1)}</td>
                <td>{Math.round(model.avgTokens).toLocaleString("en-US")}</td>
                <td>
                  {model.id === "qwen/qwen3.8-27b"
                    ? `${model.cleanMemos} clean memos / ${model.runs} runs`
                    : `${model.runs}/${model.runs} seeds`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm text-[var(--muted)]">Per-seed rows</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="mono w-full text-left text-xs">
            <thead className="text-[var(--muted)]">
              <tr>
                <th className="py-1">model</th>
                <th>seed</th>
                <th>tests</th>
                <th>min p</th>
                <th>tokens</th>
                <th>bogus shift</th>
                <th>stop</th>
              </tr>
            </thead>
            <tbody>
              {benchmark.models.flatMap((model) =>
                model.seeds.map((seed) => (
                  <tr key={`${model.id}-${seed.seed}`} className="border-t border-[var(--line)]">
                    <td className="py-1">{model.id}</td>
                    <td>{seed.seed}</td>
                    <td>{seed.tests_run}</td>
                    <td>{seed.min_p_value == null ? "—" : formatPValue(seed.min_p_value)}</td>
                    <td>{seed.total_tokens.toLocaleString("en-US")}</td>
                    <td>{seed.bogus_full_shift ? "yes" : "no"}</td>
                    <td>{seed.stop_reason}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function LimitsSection() {
  return (
    <section className="border-t border-[var(--line)] pb-8 pt-8">
      <h2 className="text-3xl">Honest limits</h2>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-[var(--muted)]">
        <li>
          The pilot benchmark has 10 seeds per model; Qwen produced 9 clean memos and hit the turn limit on 1 seed.
          Treat the 3-model percentages as a small pilot, not a large benchmark.
        </li>
        <li>
          The synthetic Q4 table draws dimensions independently. Real marketing tables have confounders and seasonality;
          the guardrail corrects multiple testing only.
        </li>
        <li>
          Bonferroni assumes independence and is conservative across correlated slices; Benjamini–Hochberg controls
          false discovery rate rather than family-wise error. Both can block genuine lifts when finite-sample power is
          borderline (e.g., Positive Control seed 1048 clears BH-FDR at q=0.0434 but fails strict Bonferroni at
          p_adj=0.1952).
        </li>
        <li>
          The $12,000 budget is a simulated decision for this prototype; FalseLift does not connect to or move real ad
          spend.
        </li>
        <li>
          Groq free tier enforces 8k TPM and 100 requests per day. Live runs use compact tool results, retry on 429 and
          tool_use_failed, and enforce per-IP and daily API rate limits.
        </li>
      </ol>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "amber" | "emerald" }) {
  const toneClass = tone === "amber" ? "text-[var(--amber)]" : tone === "emerald" ? "text-[var(--emerald)]" : "";
  return (
    <div>
      <p className={`mono text-xs uppercase ${toneClass || "text-[var(--muted)]"}`}>{label}</p>
      <p className={`mt-1 text-3xl md:text-4xl ${toneClass}`}>{value}</p>
    </div>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="border border-[var(--line)] p-4">
      <p className="mono text-xs text-[var(--muted)] uppercase">{label}</p>
      <p className="mt-2 text-2xl">{value}</p>
      <p className="mono mt-1 text-[11px] text-[var(--muted)]">{note}</p>
    </div>
  );
}

function fmt(value: number | null): string {
  return value == null ? "—" : value.toLocaleString("en-US");
}

function formatCost(usd: number | null): string {
  if (usd == null) return "—";
  if (usd < 0.01) return `$${usd.toFixed(5)}`;
  return `$${usd.toFixed(4)}`;
}

function formatLatency(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function trimAttributes(attributes: Record<string, string | number | boolean>) {
  const trimmed: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(attributes)) {
    trimmed[key] = typeof value === "string" && value.length > 280 ? `${value.slice(0, 280)}…` : value;
  }
  return trimmed;
}

function barColor(span: MirrorSpan): string {
  if (span.op === "falselift.guardrail") return "bg-[var(--emerald)]";
  if (span.op === "falselift.hypothesis_test") return "bg-[var(--amber)] opacity-75";
  if (span.op === "gen_ai.chat") return "bg-[var(--ice)]";
  if (span.op === "gen_ai.execute_tool") return "bg-[var(--amber)]";
  return "bg-[var(--crimson)]";
}
