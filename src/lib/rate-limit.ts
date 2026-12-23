type RateBucket = { day: string; count: number };

const ipBuckets = new Map<string, RateBucket>();
let globalBucket: RateBucket = { day: "", count: 0 };

export const LIVE_PER_IP_DAILY_LIMIT = 5;
export const LIVE_GLOBAL_DAILY_LIMIT = 50;

function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function checkLiveRateLimit(ip: string, now = new Date()): {
  allowed: boolean;
  reason?: string;
  retryAfterSeconds?: number;
} {
  const day = utcDay(now);
  if (globalBucket.day !== day) {
    globalBucket = { day, count: 0 };
    ipBuckets.clear();
  }
  const existing = ipBuckets.get(ip);
  const ipCount = existing && existing.day === day ? existing.count : 0;

  if (globalBucket.count >= LIVE_GLOBAL_DAILY_LIMIT) {
    return {
      allowed: false,
      reason: `Daily live Groq quota (${LIVE_GLOBAL_DAILY_LIMIT} runs/day) reached. Use Recorded Pilot Trace or try again tomorrow.`,
      retryAfterSeconds: 3600,
    };
  }
  if (ipCount >= LIVE_PER_IP_DAILY_LIMIT) {
    return {
      allowed: false,
      reason: `Per-IP live Groq limit (${LIVE_PER_IP_DAILY_LIMIT} runs/day) reached. Use Recorded Pilot Trace or try again tomorrow.`,
      retryAfterSeconds: 3600,
    };
  }

  globalBucket.count += 1;
  ipBuckets.set(ip, { day, count: ipCount + 1 });
  return { allowed: true };
}

export function resetLiveRateLimiter(): void {
  ipBuckets.clear();
  globalBucket = { day: "", count: 0 };
}
