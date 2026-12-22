import { NextResponse } from "next/server";
import { groqConfigured } from "@/lib/groq";
import { recordedSeeds } from "@/lib/replay";
import { sentryExportMode } from "@/lib/tracing";

export const runtime = "nodejs";

export async function GET() {
  const sentry = sentryExportMode();
  return NextResponse.json({
    groqConfigured: groqConfigured(),
    sentryExport: sentry,
    sentryLabel:
      sentry === "live"
        ? "Sentry export: Live (DSN configured)"
        : "Sentry export: Local Trace Mirror (set SENTRY_DSN to send to Sentry)",
    recordedSeeds: recordedSeeds(),
  });
}
