import { beforeEach, describe, expect, it } from "vitest";
import { POST } from "../src/app/api/analyze/route";
import { LIVE_PER_IP_DAILY_LIMIT, resetLiveRateLimiter } from "../src/lib/rate-limit";

function req(body: string, ip = "203.0.113.10") {
  return new Request("http://localhost:3000/api/analyze", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip,
    },
    body,
  });
}

describe("POST /api/analyze validation and rate limiting", () => {
  beforeEach(() => {
    resetLiveRateLimiter();
  });

  it("returns 400 on invalid JSON and non-object bodies", async () => {
    const r1 = await POST(req("{bad json"));
    expect(r1.status).toBe(400);
    const r2 = await POST(req("[]"));
    expect(r2.status).toBe(400);
  });

  it("returns 400 on invalid scenario, mode, seed, guarded, or relativeLift", async () => {
    const cases = [
      { scenario: "invalid" },
      { mode: "bogus" },
      { seed: -5 },
      { seed: 1.5 },
      { seed: 9_999_999 },
      { guarded: "yes" },
      { relativeLift: -0.2 },
      { relativeLift: 99 },
    ];
    for (const payload of cases) {
      const res = await POST(req(JSON.stringify(payload)));
      expect(res.status, JSON.stringify(payload)).toBe(400);
    }
  });

  it("returns 429 after per-IP live rate limit is exhausted", async () => {
    const prevKey = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    try {
      for (let i = 0; i < LIVE_PER_IP_DAILY_LIMIT; i++) {
        const res = await POST(req(JSON.stringify({ mode: "live", scenario: "zero_lift", seed: 101 }), "198.51.100.7"));
        // Without GROQ_API_KEY, analyze() returns 400 after passing rate limit
        expect(res.status).toBe(400);
      }
      const blocked = await POST(req(JSON.stringify({ mode: "live", scenario: "zero_lift", seed: 101 }), "198.51.100.7"));
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("Retry-After")).toBeTruthy();
    } finally {
      if (prevKey !== undefined) process.env.GROQ_API_KEY = prevKey;
    }
  });
});
