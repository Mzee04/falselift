import { NextResponse } from "next/server";
import { AnalyzeError, analyze, type AnalyzeRequest } from "@/lib/analyze";
import { checkLiveRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 16 * 1024;
const VALID_SCENARIOS = new Set(["zero_lift", "positive_control"]);
const VALID_MODES = new Set(["replay", "live", "positive_control"]);

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "local";
}

function validateAnalyzeRequest(raw: unknown): AnalyzeRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AnalyzeError("Request body must be a JSON object.", 400);
  }
  const obj = raw as Record<string, unknown>;
  const out: AnalyzeRequest = {};

  if (obj.scenario !== undefined) {
    if (typeof obj.scenario !== "string" || !VALID_SCENARIOS.has(obj.scenario)) {
      throw new AnalyzeError('Invalid scenario. Expected "zero_lift" or "positive_control".', 400);
    }
    out.scenario = obj.scenario as AnalyzeRequest["scenario"];
  }

  if (obj.mode !== undefined) {
    if (typeof obj.mode !== "string" || !VALID_MODES.has(obj.mode)) {
      throw new AnalyzeError('Invalid mode. Expected "replay", "live", or "positive_control".', 400);
    }
    out.mode = obj.mode as AnalyzeRequest["mode"];
  }

  if (obj.seed !== undefined) {
    if (
      typeof obj.seed !== "number" ||
      !Number.isInteger(obj.seed) ||
      obj.seed < 1 ||
      obj.seed > 1_000_000
    ) {
      throw new AnalyzeError("Invalid seed. Expected an integer between 1 and 1,000,000.", 400);
    }
    out.seed = obj.seed;
  }

  if (obj.guarded !== undefined) {
    if (typeof obj.guarded !== "boolean") {
      throw new AnalyzeError("Invalid guarded flag. Expected a boolean.", 400);
    }
    out.guarded = obj.guarded;
  }

  if (obj.relativeLift !== undefined) {
    if (
      typeof obj.relativeLift !== "number" ||
      !Number.isFinite(obj.relativeLift) ||
      obj.relativeLift <= 0 ||
      obj.relativeLift > 5
    ) {
      throw new AnalyzeError("Invalid relativeLift. Expected a number in (0, 5].", 400);
    }
    out.relativeLift = obj.relativeLift;
  }

  return out;
}

export async function POST(request: Request) {
  try {
    const contentLength = Number(request.headers.get("content-length") || "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Request body too large." }, { status: 400 });
    }

    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Request body too large." }, { status: 400 });
    }

    let parsed: unknown;
    try {
      parsed = rawText.trim() ? JSON.parse(rawText) : {};
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const body = validateAnalyzeRequest(parsed);
    const effectiveMode =
      body.scenario === "positive_control" ? "positive_control" : (body.mode ?? "replay");

    if (effectiveMode === "live") {
      const limit = checkLiveRateLimit(clientIp(request));
      if (!limit.allowed) {
        return NextResponse.json(
          { error: limit.reason },
          {
            status: 429,
            headers: { "Retry-After": String(limit.retryAfterSeconds ?? 3600) },
          },
        );
      }
    }

    const result = await analyze(body);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AnalyzeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Analysis failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
