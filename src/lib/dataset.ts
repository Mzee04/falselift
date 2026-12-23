import {
  BASE_CONVERSION,
  DIMS,
  DIMENSIONS,
  ORDER_VALUE_MEAN,
  ORDER_VALUE_SIGMA,
  SESSION_COUNT,
  type Dimension,
  isDimension,
} from "./dims";
import { createRng, standardNormals, weightedChoice } from "./rng";
import { pyRound, twoPropZ } from "./stats";

export type LiftInjection = {
  dimension: Dimension;
  value: string;
  relativeLift: number;
};

export type SessionTable = {
  seed: number;
  n: number;
  columns: Record<Dimension, string[]>;
  converted: Uint8Array;
  orderValue: Float64Array;
  injection: LiftInjection | null;
};

export type TestResult = {
  dimension: string;
  group_a: string;
  group_b: string;
  filter: string | null;
  n_a: number;
  n_b: number;
  conv_a: number;
  conv_b: number;
  lift_pct: number | null;
  z_stat: number;
  p_value: number;
};

export type TestError = { error: string };

export const MAX_TABLE_CACHE_ENTRIES = 32;
const tableCache = new Map<string, SessionTable>();

export function tableCacheSize(): number {
  return tableCache.size;
}

export function clearTableCache(): void {
  tableCache.clear();
}

function cacheKey(seed: number, injection: LiftInjection | null): string {
  if (!injection) return `${seed}:null`;
  return `${seed}:${injection.dimension}:${injection.value}:${injection.relativeLift}`;
}

function cacheGet(key: string): SessionTable | undefined {
  const existing = tableCache.get(key);
  if (!existing) return undefined;
  // Refresh LRU recency
  tableCache.delete(key);
  tableCache.set(key, existing);
  return existing;
}

function cacheSet(key: string, table: SessionTable): void {
  if (tableCache.has(key)) {
    tableCache.delete(key);
  } else if (tableCache.size >= MAX_TABLE_CACHE_ENTRIES) {
    const oldest = tableCache.keys().next().value;
    if (oldest !== undefined) tableCache.delete(oldest);
  }
  tableCache.set(key, table);
}

export function makeTable(
  seed: number,
  options?: { injectLift?: boolean; injection?: Partial<LiftInjection> },
): SessionTable {
  const injection: LiftInjection | null = options?.injectLift
    ? {
        dimension: options.injection?.dimension ?? "channel",
        value: options.injection?.value ?? "meta_ads",
        relativeLift: options.injection?.relativeLift ?? 0.55,
      }
    : null;
  const key = cacheKey(seed, injection);
  const cached = cacheGet(key);
  if (cached) return cached;

  const rng = createRng(seed);
  const columns = {} as Record<Dimension, string[]>;
  for (const dim of DIMENSIONS) {
    columns[dim] = weightedChoice(rng, DIMS[dim].values, DIMS[dim].probs, SESSION_COUNT);
  }

  const uniforms = rng.random(SESSION_COUNT) as number[];
  const converted = new Uint8Array(SESSION_COUNT);
  for (let i = 0; i < SESSION_COUNT; i++) {
    converted[i] = uniforms[i] < BASE_CONVERSION ? 1 : 0;
  }

  if (injection) {
    if (!DIMS[injection.dimension].values.includes(injection.value as never)) {
      throw new Error(`Unknown lift cohort ${injection.dimension}=${injection.value}`);
    }
    const liftRng = createRng(seed + 10_000);
    const liftDraws = liftRng.random(SESSION_COUNT) as number[];
    const liftP = Math.min(0.99, BASE_CONVERSION * (1 + injection.relativeLift));
    const labels = columns[injection.dimension];
    for (let i = 0; i < SESSION_COUNT; i++) {
      if (labels[i] === injection.value) converted[i] = liftDraws[i] < liftP ? 1 : 0;
    }
  }

  let convertedCount = 0;
  for (let i = 0; i < SESSION_COUNT; i++) convertedCount += converted[i];
  const normals = standardNormals(rng, convertedCount);
  const orderValue = new Float64Array(SESSION_COUNT);
  const mu = Math.log(ORDER_VALUE_MEAN) - (ORDER_VALUE_SIGMA ** 2) / 2;
  let k = 0;
  for (let i = 0; i < SESSION_COUNT; i++) {
    if (converted[i] === 1) {
      const raw = Math.exp(mu + ORDER_VALUE_SIGMA * normals[k++]);
      orderValue[i] = pyRound(raw, 2);
    }
  }

  const table: SessionTable = {
    seed,
    n: SESSION_COUNT,
    columns,
    converted,
    orderValue,
    injection,
  };
  cacheSet(key, table);
  return table;
}

export function datasetSchema(table: SessionTable) {
  const columns: Record<string, string[] | string> = {};
  for (const dim of DIMENSIONS) {
    columns[dim] = [...new Set(table.columns[dim])].sort();
  }
  columns.converted = "0/1 (purchase in session)";
  columns.order_value = "USD, 0 if not converted";
  let sum = 0;
  for (let i = 0; i < table.n; i++) sum += table.converted[i];
  return {
    table: "q4_campaign_sessions",
    row_count: table.n,
    columns,
    overall_conversion_rate: pyRound(sum / table.n, 4),
    injected_lift: table.injection,
  };
}

export function runTest(
  table: SessionTable,
  dimension: string,
  groupA: string,
  groupB: string,
  filterColumn?: string | null,
  filterValue?: string | null,
): TestResult | TestError {
  if (!isDimension(dimension)) {
    return { error: `unknown dimension ${dimension}; valid: ${DIMENSIONS.join(",")}` };
  }
  const vals = DIMS[dimension].values as readonly string[];
  if (!vals.includes(groupA) || !vals.includes(groupB)) {
    return { error: `invalid groups; ${dimension} values: ${JSON.stringify(vals)}` };
  }

  let filter: string | null = null;
  if (filterColumn && filterValue) {
    if (!isDimension(filterColumn)) return { error: `unknown filter_column ${filterColumn}` };
    const filterVals = DIMS[filterColumn].values as readonly string[];
    if (!filterVals.includes(filterValue)) {
      return { error: `invalid filter_value; ${filterColumn} values: ${JSON.stringify(filterVals)}` };
    }
    if (filterColumn === dimension) return { error: "filter_column must differ from dimension" };
    filter = `${filterColumn}=${filterValue}`;
  }

  let nA = 0;
  let nB = 0;
  let xA = 0;
  let xB = 0;
  const dimCol = table.columns[dimension];
  const filterCol = filter && filterColumn && isDimension(filterColumn) ? table.columns[filterColumn] : null;
  for (let i = 0; i < table.n; i++) {
    if (filterCol && filterValue && filterCol[i] !== filterValue) continue;
    if (dimCol[i] === groupA) {
      nA += 1;
      xA += table.converted[i];
    } else if (dimCol[i] === groupB) {
      nB += 1;
      xB += table.converted[i];
    }
  }

  const tested = twoPropZ(xA, nA, xB, nB);
  if (!tested) return { error: "empty group" };
  return {
    dimension,
    group_a: groupA,
    group_b: groupB,
    filter,
    n_a: nA,
    n_b: nB,
    conv_a: pyRound(tested.p1, 4),
    conv_b: pyRound(tested.p2, 4),
    lift_pct: tested.p2 > 0 ? pyRound((tested.p1 / tested.p2 - 1) * 100, 2) : null,
    z_stat: pyRound(tested.z, 3),
    // Keep full-precision p-value internally; round/format only at display time.
    p_value: tested.pValue,
  };
}

export function isTestResult(value: unknown): value is TestResult {
  return Boolean(value && typeof value === "object" && "p_value" in value);
}

export function allPairwiseTests(table: SessionTable): TestResult[] {
  const out: TestResult[] = [];
  for (const dim of DIMENSIONS) {
    const vals = DIMS[dim].values;
    for (let i = 0; i < vals.length; i++) {
      for (let j = i + 1; j < vals.length; j++) {
        const result = runTest(table, dim, vals[i], vals[j]);
        if (isTestResult(result)) out.push(result);
      }
    }
  }
  return out;
}
