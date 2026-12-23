import { describe, expect, it } from "vitest";
import {
  MAX_TABLE_CACHE_ENTRIES,
  clearTableCache,
  datasetSchema,
  isTestResult,
  makeTable,
  runTest,
  tableCacheSize,
} from "../src/lib/dataset";
import { DIMENSIONS } from "../src/lib/dims";
import { pyRound } from "../src/lib/stats";

describe("zero-lift dataset", () => {
  it("is deterministic and matches the pilot seed-101 fingerprint", () => {
    const a = makeTable(101);
    const b = makeTable(101);
    expect(a.n).toBe(12_000);
    expect(a.columns.channel.slice(0, 8)).toEqual([
      "youtube",
      "google_search",
      "email",
      "tiktok",
      "meta_ads",
      "affiliate",
      "affiliate",
      "google_search",
    ]);
    expect(Array.from(a.converted)).toEqual(Array.from(b.converted));
    expect(datasetSchema(a).overall_conversion_rate).toBe(0.0424);
  });

  it("keeps conversion independent of each dimension", () => {
    const table = makeTable(101);
    let converted = 0;
    for (let i = 0; i < table.n; i++) converted += table.converted[i];
    const overall = converted / table.n;
    expect(overall).toBeGreaterThan(0.035);
    expect(overall).toBeLessThan(0.05);

    for (const dim of DIMENSIONS) {
      const buckets = new Map<string, { n: number; c: number }>();
      for (let i = 0; i < table.n; i++) {
        const key = table.columns[dim][i];
        const bucket = buckets.get(key) ?? { n: 0, c: 0 };
        bucket.n += 1;
        bucket.c += table.converted[i];
        buckets.set(key, bucket);
      }
      for (const bucket of buckets.values()) {
        const rate = bucket.c / bucket.n;
        expect(Math.abs(rate - overall)).toBeLessThan(0.02);
      }
    }
  });

  it("reproduces the recorded SAVE15 vs WELCOME10 test on seed 101 with full-precision p_value", () => {
    const table = makeTable(101);
    const result = runTest(table, "promo_code", "SAVE15", "WELCOME10");
    expect(isTestResult(result)).toBe(true);
    if (!isTestResult(result)) return;
    expect(result).toMatchObject({
      n_a: 1407,
      n_b: 2274,
      conv_a: 0.0533,
      conv_b: 0.0325,
      lift_pct: 63.8,
    });
    expect(pyRound(result.p_value, 4)).toBe(0.0019);
    expect(result.p_value).not.toBe(0.0019);
  });

  it("draws converted order values around the $68 lognormal mean", () => {
    const table = makeTable(101);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < table.n; i++) {
      if (table.converted[i]) {
        sum += table.orderValue[i];
        n += 1;
        expect(table.orderValue[i]).toBeGreaterThan(0);
      } else {
        expect(table.orderValue[i]).toBe(0);
      }
    }
    expect(sum / n).toBeGreaterThan(55);
    expect(sum / n).toBeLessThan(85);
  });

  it("bounds the in-memory table cache with an LRU cap", () => {
    clearTableCache();
    for (let seed = 2001; seed <= 2060; seed++) {
      makeTable(seed);
    }
    expect(tableCacheSize()).toBe(MAX_TABLE_CACHE_ENTRIES);
  });
});
