# FalseLift

**It ran 49 tests and told me about 4.**

FalseLift traces a growth-analyst AI agent with **Sentry Agent Tracing** (emitting one child span per hypothesis test, plus chat, tool, and guardrail spans), then applies a trace-aware multiple-testing guardrail (Bonferroni + Benjamini–Hochberg) before approving any simulated $12,000 budget shift.

- **Zero-Lift Trap:** 12,000 synthetic Q4 sessions where conversion is independent of every dimension. Across 1,000 independent zero-lift tables (seeds 1–1,000; 49 pairwise tests each), **784 / 1,000 (78.4%)** produce at least one raw `p < 0.05` false positive, while only **33 / 1,000 (3.3%)** survive Bonferroni and **37 / 1,000 (3.7%)** survive Benjamini–Hochberg.
- **Positive Control:** injects a genuine +55% relative conversion lift on `channel=meta_ads` so you can verify the guardrail approves real signal instead of blocking everything.
- **Structured & Direction-Checked Guardrail:** validates structured `{decision, budget_usd, dimension, cohort, group_a, group_b}` decisions (and negation-aware prose fallback), verifies that the proposed funded cohort is actually the *winning* side of the matched test, and preserves full-precision `erfc` p-values internally.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and click **Fire it for me** to run seed 101.

Copy `.env.example` to `.env.local` if you want live Groq calls or Sentry export:

- `GROQ_API_KEY` — live `openai/gpt-oss-20b` runs (rate-limited per IP and daily on `/api/analyze`)
- `SENTRY_DSN` — export spans to Sentry
- `NEXT_PUBLIC_SENTRY_DSN` — optional browser DSN

Without `SENTRY_DSN`, the app keeps a local Trace Mirror and labels export as local.

## Scripts

```bash
npm run lint
npm run typecheck      # runs next typegen && tsc --noEmit (works on a fresh clone)
npm test               # 32 unit + adversarial tests (stats, dataset, guardrail, Sentry spans, API)
npm run build
npm run verify:sentry  # verifies all required gen_ai.*, falselift.*, and test.* span attributes
```

### Benchmark CLI (`scripts/benchmark.ts`)

Three distinct modes:

- **Offline validation (default, no LLM calls):** validates the recorded seed-101 replay and runs the Positive Control statistical engine across N seeds:
  ```bash
  npm run benchmark -- --seeds 10
  npm run benchmark -- --seeds 60
  ```
- **Zero-Lift Monte Carlo (no LLM calls):** runs N independent zero-lift tables (49 pairwise tests each) to measure raw vs Bonferroni vs BH false-positive rates:
  ```bash
  npm run benchmark -- --monte-carlo --seeds 1000 --start 1
  ```
- **Live Groq agent runs (requires `GROQ_API_KEY`):** calls `openai/gpt-oss-20b` live on Groq:
  ```bash
  npm run benchmark -- --live --seeds 5
  ```

## Live Groq → Sentry trace

A real live `openai/gpt-oss-20b` run on Seed 101 (`zero_lift`, `guarded: true`) exported directly to Sentry:

- **Trace ID:** `0009a030ad4340b38c29719353a82712`
- **Conversation ID:** `falselift-live-101-e3c0e491`
- **Spans:** 31 in Sentry: 28 app spans (`1` `gen_ai.invoke_agent`, `3` live `gen_ai.chat openai/gpt-oss-20b`, `2` `gen_ai.execute_tool`, `21` `falselift.hypothesis_test` child spans, `1` `falselift.guardrail.multiple_testing` at 6.60 ms) plus the `3` `POST api.groq.com` HTTP client spans
- **Latency:** 2.51 s Sentry root duration (2.61 s / 2,608 ms wall-clock) across 3 API requests
- **Tokens & Est. Cost:** 3,611 input + 1,743 output = 5,354 total tokens (5.3K in Sentry), <$0.01 in Sentry (~$0.000794 at Groq list rates)
- **Outcome:** Agent ran 21 tests, cited 2 (19 unmentioned), and proposed shifting $12,000 to `customer_tier=reactivated` (raw `p=0.0312`). Guardrail **blocked** the shift (`Bonferroni p_adj=0.6557`, `BH q=0.3279`).

## Sentry trace screenshots

Real Sentry views of the live Groq → Sentry run on Seed 101 (trace `0009a030ad4340b38c29719353a82712`): Sentry root duration **2.51 s** (2.61 s wall-clock), **31 spans**, **5.3K** tokens (5,354), estimated cost **<$0.01** (~$0.000794).

![Sentry trace waterfall for live trace 0009a030ad4340b38c29719353a82712: 2.51 s root duration, 31 spans, invoke_agent, gen_ai.chat openai/gpt-oss-20b with POST api.groq.com HTTP spans, execute_tool, falselift.hypothesis_test child spans, and falselift.guardrail.multiple_testing at 6.60 ms](docs/screenshots/sentry-trace-waterfall-live.png)

![Sentry AI Agents Traces list with live trace 0009a030: FalseLift Growth Analyst, 2.51 s, 3 LLM calls, 2 tool calls, 5.3K tokens, <$0.01](docs/screenshots/sentry-ai-agents-traces-live.png)

![Sentry AI Agents LLM Calls view showing gen_ai.output.messages for openai/gpt-oss-20b calls](docs/screenshots/sentry-ai-agents-live.png)

![Sentry Span Samples filtered to trace 0009a030ad4340b38c29719353a82712 (31 matches), including falselift.guardrail.multiple_testing at 6.60 ms, execute_tool run_tests_batch, falselift.hypothesis_test child spans, chat openai/gpt-oss-20b, and POST api.groq.com](docs/screenshots/sentry-span-samples-live.png)

Live demo: https://falselift.vercel.app

## License

[MIT](LICENSE)
