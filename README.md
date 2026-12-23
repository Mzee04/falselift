# FalseLift

My AI analyst found a lift. Sentry found the 49 tests it didn't mention.

FalseLift traces a growth-analyst agent with Sentry Agent Tracing, then applies a trace-aware multiple-testing guardrail before any $12,000 budget shift.

Positive Control injects a +55% relative conversion lift on `channel=meta_ads`. That cohort is large enough for the injected effect to survive Bonferroni and Benjamini–Hochberg correction across the 49 pairwise tests the control runs.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). **Fire it for me** replays the recorded `openai/gpt-oss-20b` seed 101 pilot.

Copy `.env.example` to `.env.local` if you want live Groq calls or Sentry export:

- `GROQ_API_KEY` — live `openai/gpt-oss-20b` runs
- `SENTRY_DSN` — send spans to Sentry
- `NEXT_PUBLIC_SENTRY_DSN` — optional browser DSN

Without `SENTRY_DSN`, the app keeps a local Trace Mirror and labels export as local.

## Scripts

```bash
npm test
npm run typecheck
npm run build
npm run verify:sentry
npm run benchmark -- --seeds 10
npm run benchmark -- --seeds 60
```

`scripts/benchmark.ts` defaults to 10 seeds and can run 60. Pass `--live` only when `GROQ_API_KEY` is set.

## Pilot data

Recorded traces and benchmark inputs live in `data/pilot/`. Displayed pilot numbers are read from those files.

## Sentry trace screenshots

Real Sentry spans from a seed 101 replay of the FalseLift Growth Analyst, exported to Sentry from the app.

![Sentry Trace Samples for trace ac0b5fec: POST /api/analyze root with invoke_agent, chat, execute_tool, and falselift.guardrail spans](docs/screenshots/sentry-trace-waterfall-seed101.png)

![Sentry Span Samples filtered to trace ac0b5fec, including execute_tool run_tests_batch and falselift.guardrail.multiple_testing](docs/screenshots/sentry-span-samples-seed101-clean.png)

![Sentry Span Samples (full view) for trace ac0b5fec](docs/screenshots/sentry-span-samples-seed101-full.png)

Live demo: https://falselift.vercel.app
