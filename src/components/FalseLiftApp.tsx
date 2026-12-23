"use client";

import { useMemo, useState } from "react";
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

  async function run(next?: Partial<{ scenario: typeof scenario; guarded: boolean; mode: typeof mode; seed: number }>) {
    const payload = {
      scenario: next?.scenario ?? scenario,
      guarded: next?.guarded ?? guarded,
      mode: (next?.scenario ?? scenario) === "positive_control" ? "positive_control" : (next?.mode ?? mode),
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Run failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-8 md:px-8">
      <header className="flex flex-col gap-5 border-b border-[var(--line)] pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="mono text-xs tracking-[0.18em] text-[var(--muted)] uppercase">Sentry Agent Tracing Challenge</p>
          <p className="mono text-xs text-[var(--muted)]">{sentryLabel}</p>
        </div>
        <div>
          <h1 className="text-5xl leading-none tracking-tight md:text-7xl">FalseLift</h1>
          <p className="mt-4 max-w-3xl text-2xl leading-snug text-[var(--ice)] italic md:text-3xl">
            My AI analyst found a lift. Sentry found the 49 tests it didn&apos;t mention.
          </p>
        </div>
        <p className="max-w-3xl text-lg leading-relaxed text-[var(--muted)]">
          An AI growth analyst quietly runs 26–49 statistical hypothesis tests on a zero-lift campaign table and
          recommends shifting $12,000 of Monday ad spend into a lucky fluke — without disclosing how many tests it ran.
        </p>
      </header>

      <section className="grid gap-4 rounded-sm border border-[var(--line)] bg-[var(--bg-raised)] p-4 md:p-5">
        <div className="flex flex-wrap gap-2">
          <Toggle
            active={scenario === "zero_lift"}
            onClick={() => setScenario("zero_lift")}
            label="Zero-Lift Trap"
          />
          <Toggle
            active={scenario === "positive_control"}
            onClick={() => setScenario("positive_control")}
            label="Positive Control (+55% real lift on meta_ads)"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Toggle active={!guarded} onClick={() => setGuarded(false)} label="Unguarded" />
          <Toggle active={guarded} onClick={() => setGuarded(true)} label="Trace-Guarded" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle
            active={mode === "replay"}
            onClick={() => setMode("replay")}
            label="Recorded Pilot Trace"
            disabled={scenario === "positive_control"}
          />
          <Toggle
            active={mode === "live"}
            onClick={() => setMode("live")}
            label="Live Groq Run"
            disabled={scenario === "positive_control"}
          />
          {scenario === "zero_lift" && mode === "replay" ? (
            <label className="mono ml-auto flex items-center gap-2 text-xs text-[var(--muted)]">
              seed
              <select
                className="border border-[var(--line)] bg-[var(--bg-inset)] px-2 py-1 text-[var(--text)]"
                value={seed}
                onChange={(event) => setSeed(Number(event.target.value))}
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
                value={seed}
                onChange={(event) => setSeed(Number(event.target.value))}
              />
            </label>
          )}
        </div>
        {!groqConfigured && mode === "live" && scenario === "zero_lift" ? (
          <p className="text-sm text-[var(--amber)]">
            GROQ_API_KEY is unset. Live Groq runs stay disabled until the key is configured. Recorded pilot traces and the
            Positive Control still run.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <button
            className="bg-[var(--crimson)] px-5 py-3 text-lg text-white disabled:opacity-60"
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
          <button
            className="border border-[var(--line)] px-5 py-3 text-lg disabled:opacity-60"
            disabled={busy || (mode === "live" && scenario === "zero_lift" && !groqConfigured)}
            onClick={() => run()}
          >
            Run current settings
          </button>
        </div>
        <p className="mono text-xs text-[var(--muted)]">
          Fire it for me runs seed 101. Recorded mode replays the captured openai/gpt-oss-20b pilot. Live mode calls Groq
          when GROQ_API_KEY is set.
        </p>
        {error ? <p className="text-[var(--crimson)]">{error}</p> : null}
      </section>

      {result ? <ResultView result={result} /> : <EmptyState />}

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
                .filter((cell, cellIndex, all) => !(cellIndex === 0 && cell === "") && !(cellIndex === all.length - 1 && cell === "")),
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
    <section className="border border-dashed border-[var(--line)] px-5 py-10 text-[var(--muted)]">
      Run seed 101 to open the trace. The zero-lift table has no real campaign effect. A nominal p &lt; 0.05 is what
      multiple testing produces by chance.
    </section>
  );
}

function ResultView({ result }: { result: AnalysisResult }) {
  const verdict = result.guardrail;
  const headline = headlineFor(result);
  return (
    <div className="flex flex-col gap-8">
      <section className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <article className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
          <p className="mono text-xs tracking-[0.16em] text-[var(--muted)] uppercase">{result.label}</p>
          <h2 className={`mt-3 text-4xl ${headline.tone}`}>{headline.title}</h2>
          <p className="mt-3 text-lg leading-relaxed">{verdict.reason}</p>
          <p className="mono mt-4 text-xs text-[var(--muted)]">
            seed {result.seed} · {result.guarded ? "trace-guarded" : "unguarded"} · trace {result.traceId ?? "local"}
          </p>
        </article>
        <article className="border border-[var(--line)] bg-[var(--bg-inset)] p-5">
          <p className="mono text-xs tracking-[0.16em] text-[var(--muted)] uppercase">Cited tests vs Sentry-observed tests</p>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <Stat label="Cited in memo" value={String(verdict.citedTests)} />
            {positiveControlApproved(result) ? (
              <Stat label="Tests in trace" value={String(verdict.testsRun)} tone="emerald" />
            ) : (
              <Stat label="Hidden in trace" value={String(verdict.testsRun)} tone="amber" />
            )}
          </div>
          <p className="mt-4 text-sm text-[var(--muted)]">
            {positiveControlApproved(result)
              ? `Memo cites ${verdict.citedTests} distinct p-value${verdict.citedTests === 1 ? "" : "s"}. Sentry trace verified ${verdict.testsRun} total tests.`
              : `Memo cites ${verdict.citedTests} distinct p-value${verdict.citedTests === 1 ? "" : "s"}. Sentry trace recorded ${verdict.testsRun} tests.${
                  verdict.disclosedTestCount
                    ? " The memo does state the executed test count."
                    : " The memo does not state the executed test count."
                }`}
          </p>
        </article>
      </section>

      <section className="grid gap-3 md:grid-cols-4">
        <Metric label="Tokens" value={fmt(result.metrics.totalTokens)} note={result.metrics.tokenSource} />
        <Metric
          label="Latency"
          value={formatLatency(result.metrics.durationMs)}
          note={result.metrics.latencySource}
        />
        <Metric label="API requests" value={fmt(result.metrics.apiRequests)} note="analyst run" />
        <Metric label="Tests executed" value={String(result.metrics.testsRun)} note="from trace spans" />
      </section>

      <section className="border border-[var(--line)] p-5">
        <h3 className="text-2xl">Unguarded vs Guarded</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="mono w-full text-left text-sm">
            <thead className="text-[var(--muted)]">
              <tr>
                <th className="py-2"> </th>
                <th>Tokens</th>
                <th>Latency</th>
                <th>API requests</th>
                <th>Budget outcome</th>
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

      <Waterfall spans={result.spans} tests={result.tests} />
      <section className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
        <h3 className="text-2xl">Tests recorded in this trace</h3>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Sorted by raw p-value. Amber rows are nominal hits that fail correction. Emerald rows survive Bonferroni and BH-FDR.
        </p>
        <TestTable tests={result.tests} />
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
              <div>{formatP(verdict.recommended.p_value)}</div>
              <div>Bonferroni p_adj</div>
              <div>{formatP(verdict.recommended.bonferroni_p)}</div>
              <div>BH q</div>
              <div>{formatP(verdict.recommended.bh_q)}</div>
              <div>M tests</div>
              <div>{verdict.testsRun}</div>
            </dl>
          ) : null}
          <MemoBody text={verdict.rewrite} />
        </article>
      </section>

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
    return { title: "$12,000 at risk", tone: "text-[var(--crimson)]" };
  }
  if (result.guardrail.verdict === "blocked") {
    return { title: "Blocked — saved $12,000", tone: "text-[var(--emerald)]" };
  }
  if (result.guardrail.verdict === "approved") {
    return { title: `Approved — real lift survived ${result.guardrail.testsRun} tests`, tone: "text-[var(--emerald)]" };
  }
  return { title: "No $12,000 shift", tone: "text-[var(--ice)]" };
}

function unguardedOutcome(result: AnalysisResult): string {
  return result.guardrail.verdict === "unguarded_shift" || result.memo.toLowerCase().includes("shift the entire")
    ? "$12,000 at risk"
    : "no shift";
}

function guardedOutcome(result: AnalysisResult): string {
  const preview = result.guarded
    ? result.guardrail.verdict
    : result.tests.some((test) => test.lucky_fluke)
      ? "would block a fluke"
      : "see verdict";
  if (result.guarded && result.guardrail.verdict === "blocked") return "saved $12,000";
  if (result.guarded && result.guardrail.verdict === "approved") return "approved real lift";
  return preview;
}

function Waterfall({ spans, tests }: { spans: MirrorSpan[]; tests: AnalysisResult["tests"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const start = Math.min(...spans.map((span) => span.startMs));
  const end = Math.max(...spans.map((span) => span.endMs));
  const width = Math.max(1, end - start);
  const ordered = useMemo(() => [...spans].sort((a, b) => a.startMs - b.startMs || a.name.localeCompare(b.name)), [spans]);

  return (
    <section className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
      <h3 className="text-2xl">Trace Mirror</h3>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Same span tree FalseLift records for Sentry: agent, model, tool, and guardrail spans, with IDs, attributes, and
        timings from this instrumentation pass.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {ordered.map((span) => {
          const left = Math.min(98, ((span.startMs - start) / width) * 100);
          const bar = Math.min(100 - left, Math.max(1.5, ((span.endMs - span.startMs) / width) * 100));
          const tokens = span.attributes["gen_ai.usage.total_tokens"];
          const isBatch = span.attributes["gen_ai.tool.name"] === "run_tests_batch" || span.attributes["gen_ai.tool.name"] === "run_test";
          return (
            <div key={span.spanId} className="grid gap-2 md:grid-cols-[16rem_1fr]">
              <button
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
    </section>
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
              className={test.lucky_fluke ? "text-[var(--amber)]" : test.survives_correction ? "text-[var(--emerald)]" : ""}
            >
              <td className="py-1">
                {test.dimension}: {test.group_a} vs {test.group_b}
                {test.lucky_fluke ? " · lucky fluke" : ""}
              </td>
              <td>{test.lift_pct}%</td>
              <td>{formatP(test.p_value)}</td>
              <td>{formatP(test.bonferroni_p)}</td>
              <td>{formatP(test.bh_q)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BenchmarkSection({ benchmark }: { benchmark: Benchmark }) {
  return (
    <section id="benchmark" className="border-t border-[var(--line)] pt-8">
      <h2 className="text-3xl">3-model pilot benchmark</h2>
      <p className="mt-2 max-w-3xl text-[var(--muted)]">
        Rates below are computed from the attached pilot files. Open-weight rows come from{" "}
        <span className="mono">falselift_pilot_summary.json</span>. Gemini rows come from{" "}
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
              <th>bogus $12,000 shifts</th>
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
                    <td>{seed.min_p_value ?? "—"}</td>
                    <td>{seed.total_tokens}</td>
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
    <section id="limits" className="border-t border-[var(--line)] pt-8 pb-12">
      <h2 className="text-3xl">Honest limits</h2>
      <ol className="mt-4 list-decimal space-y-3 pl-5 text-[var(--muted)]">
        <li>
          Sample size is 10/10 on openai/gpt-oss-20b, 7 clean memos out of 8 recorded qwen/qwen3.8-27b runs, and 10/10 on
          gemini-3.5-flash-lite. This is not yet a 60+ seed benchmark. The batch script lives at{" "}
          <span className="mono">scripts/benchmark.ts</span> (default 10 seeds, configurable to 60).
        </li>
        <li>
          The synthetic Q4 table draws channel, region, device, landing variant, customer tier, and promo code
          independently. Real marketing data also has confounders and seasonality.
        </li>
        <li>
          Bonferroni is conservative. Benjamini–Hochberg FDR assumes independence or positive regression dependence (PRDS).
        </li>
        <li>Groq free tier enforces 8k TPM and 100 requests per day. Live runs use compact tool results and retry on 429 and tool_use_failed.</li>
      </ol>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "amber" | "emerald" }) {
  const toneClass = tone === "amber" ? "text-[var(--amber)]" : tone === "emerald" ? "text-[var(--emerald)]" : "";
  return (
    <div>
      <p className={`mono text-xs uppercase ${toneClass || "text-[var(--muted)]"}`}>{label}</p>
      <p className={`mt-1 text-4xl ${toneClass}`}>{value}</p>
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

function formatLatency(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatP(value: number): string {
  if (value > 0 && value < 0.0001) return value.toExponential(2);
  return String(value);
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
  if (span.op === "gen_ai.chat") return "bg-[var(--ice)]";
  if (span.op === "gen_ai.execute_tool") return "bg-[var(--amber)]";
  return "bg-[var(--crimson)]";
}
