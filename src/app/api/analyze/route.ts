import { NextResponse } from "next/server";
import { AnalyzeError, analyze, type AnalyzeRequest } from "@/lib/analyze";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as AnalyzeRequest;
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
