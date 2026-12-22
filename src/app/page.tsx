import { FalseLiftApp } from "@/components/FalseLiftApp";
import { loadBenchmark } from "@/lib/benchmark";
import { groqConfigured } from "@/lib/groq";
import { sentryExportMode } from "@/lib/tracing";

export const dynamic = "force-dynamic";

export default function Home() {
  const benchmark = loadBenchmark();
  const sentry = sentryExportMode();
  return (
    <FalseLiftApp
      benchmark={benchmark}
      groqConfigured={groqConfigured()}
      sentryLabel={
        sentry === "live"
          ? "Sentry export: Live (DSN configured)"
          : "Sentry export: Local Trace Mirror (set SENTRY_DSN to send to Sentry)"
      }
    />
  );
}
