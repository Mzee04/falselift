import { NextResponse } from "next/server";
import { loadBenchmark } from "@/lib/benchmark";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(loadBenchmark());
}
