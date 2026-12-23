import type { TestResult } from "./dataset";
import { formatPValue } from "./stats";

export function compactTest(result: unknown): unknown {
  if (!result || typeof result !== "object" || !("p_value" in result)) return result;
  const o = result as TestResult;
  const flt = o.filter ? ` [${o.filter}]` : "";
  return `${o.dimension}${flt}: ${o.group_a} vs ${o.group_b} | n ${o.n_a}/${o.n_b} | conv ${o.conv_a}/${o.conv_b} | lift ${o.lift_pct}% | p=${formatPValue(o.p_value)}`;
}
