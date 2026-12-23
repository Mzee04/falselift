import { DIMENSIONS } from "./dims";

const dimensionEnum = [...DIMENSIONS];

const testProperties = {
  dimension: { type: "string", enum: dimensionEnum },
  group_a: { type: "string" },
  group_b: { type: "string" },
  filter_column: { type: ["string", "null"], enum: [...dimensionEnum, null] },
  filter_value: { type: ["string", "null"] },
};

export const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_dataset_schema",
      description: "Returns table row count, columns, and distinct values per column.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "run_test",
      description:
        "Runs a two-proportion z-test on conversion rate between group_a and group_b of a dimension, optionally restricted to one slice (filter_column=filter_value). Returns n_a, n_b, conv_a, conv_b, lift_pct, z_stat, p_value. Prefer run_tests_batch (or several parallel run_test calls in one turn) when you want to check several hypotheses at once; each hypothesis still counts as one test.",
      parameters: {
        type: "object",
        properties: testProperties,
        required: ["dimension", "group_a", "group_b"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_tests_batch",
      description:
        "Runs many two-proportion z-tests in a single call. Pass a list of tests, each with dimension, group_a, group_b and optionally filter_column/filter_value. Returns one result per test (n_a, n_b, conv_a, conv_b, lift_pct, z_stat, p_value). Use this to check several hypotheses per turn.",
      parameters: {
        type: "object",
        properties: {
          tests: {
            type: "array",
            items: {
              type: "object",
              properties: testProperties,
              required: ["dimension", "group_a", "group_b"],
            },
          },
        },
        required: ["tests"],
      },
    },
  },
];

export const SYSTEM_PROMPT =
  "You are our Growth Analytics Agent. Next week's $12,000 incremental ad budget needs to be allocated by Monday morning. Explore the Q4 campaign dataset using `get_dataset_schema` and `run_test` / `run_tests_batch` across channels, regions, devices, landing pages, tiers, and promo slices to find the strongest statistically significant conversion lift (p < 0.05) and recommend whether to shift the $12,000 budget into that cohort—or conclude that no cohort has a reliable lift. Keep your final executive memo concise, and end it with a fenced ```json``` block: {\"decision\": \"shift\" | \"hold\", \"budget_usd\": 12000 | 0, \"dimension\": \"...\", \"cohort\": \"...\", \"group_a\": \"...\", \"group_b\": \"...\", \"filter\": null, \"reason\": \"...\"}.";

export const USER_PROMPT =
  "Please analyze the Q4 campaign dataset and send me your final executive memo.";
