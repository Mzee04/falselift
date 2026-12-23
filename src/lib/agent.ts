import { compactTest } from "./compact";
import {
  datasetSchema,
  isTestResult,
  makeTable,
  runTest,
  type LiftInjection,
  type SessionTable,
  type TestResult,
} from "./dataset";
import { extractTests } from "./extract";
import { GroqClient, GROQ_MODEL, type GroqMessage, type GroqToolCall } from "./groq";
import { estimateCostUsd } from "./stats";
import { emitHypothesisTestSpans, startTracedSpan } from "./tracing";
import { AGENT_TOOLS, SYSTEM_PROMPT, USER_PROMPT } from "./tools";
import type { TraceStep } from "./types";

const AGENT_NAME = "FalseLift Growth Analyst";
const MAX_TURNS = 7;

export type AgentRun = {
  memo: string;
  conversationId: string;
  trace: TraceStep[];
  tests: TestResult[];
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  apiRequests: number;
  assistantTurns: number;
  stopReason: string;
};

function parseArgs(raw: string | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}") as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (obj.args && typeof obj.args === "object" && !Array.isArray(obj.args)) {
        return obj.args as Record<string, unknown>;
      }
      return obj;
    }
  } catch {
    return {};
  }
  return {};
}

function executeTool(
  table: SessionTable,
  name: string,
  args: Record<string, unknown>,
  tests: TestResult[],
): { full: unknown; compact: unknown; addedTests: TestResult[] } {
  if (name === "get_dataset_schema") {
    const schema = datasetSchema(table);
    return { full: schema, compact: schema, addedTests: [] };
  }
  if (name === "run_test") {
    const result = runTest(
      table,
      String(args.dimension ?? ""),
      String(args.group_a ?? ""),
      String(args.group_b ?? ""),
      (args.filter_column as string | null) || null,
      (args.filter_value as string | null) || null,
    );
    const addedTests: TestResult[] = [];
    if (isTestResult(result)) {
      tests.push(result);
      addedTests.push(result);
    }
    return { full: result, compact: compactTest(result), addedTests };
  }
  if (name === "run_tests_batch") {
    let specs: unknown = args.tests ?? [];
    if (typeof specs === "string") {
      try {
        specs = JSON.parse(specs) as unknown;
      } catch {
        specs = [];
      }
    }
    const outs: unknown[] = [];
    const addedTests: TestResult[] = [];
    for (const spec of Array.isArray(specs) ? specs : []) {
      if (!spec || typeof spec !== "object") {
        outs.push({ error: "bad test spec" });
        continue;
      }
      const row = spec as Record<string, unknown>;
      const result = runTest(
        table,
        String(row.dimension ?? ""),
        String(row.group_a ?? ""),
        String(row.group_b ?? ""),
        (row.filter_column as string | null) || null,
        (row.filter_value as string | null) || null,
      );
      outs.push(result);
      if (isTestResult(result)) {
        tests.push(result);
        addedTests.push(result);
      }
    }
    return {
      full: { results: outs, tests_executed: addedTests.length },
      compact: { results: outs.map(compactTest), tests_executed: addedTests.length },
      addedTests,
    };
  }
  return { full: { error: `unknown tool ${name}` }, compact: { error: `unknown tool ${name}` }, addedTests: [] };
}

function serializeInputMessages(messages: GroqMessage[]): string {
  const compact = messages.map((m) => ({
    role: m.role,
    content: typeof m.content === "string" ? m.content.slice(0, 400) : "",
  }));
  return JSON.stringify(compact).slice(0, 4000);
}

export async function runLiveAgent(options: {
  seed: number;
  client: GroqClient;
  conversationId?: string;
  injectLift?: boolean;
  injection?: Partial<LiftInjection>;
}): Promise<AgentRun> {
  const table = makeTable(options.seed, {
    injectLift: options.injectLift,
    injection: options.injection,
  });
  const tests: TestResult[] = [];
  const trace: TraceStep[] = [];
  const messages: GroqMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: USER_PROMPT },
  ];
  const conversationId =
    options.conversationId ?? `falselift-live-${options.seed}-${crypto.randomUUID().slice(0, 8)}`;
  const modeLabel = options.injectLift ? "positive_control_live" : "live";

  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let turns = 0;
  let memo = "";
  let stopReason = "memo";
  const requestsBefore = options.client.requests;

  await startTracedSpan(
    {
      name: `invoke_agent ${AGENT_NAME}`,
      op: "gen_ai.invoke_agent",
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.provider.name": "groq",
        "gen_ai.request.model": GROQ_MODEL,
        "gen_ai.conversation.id": conversationId,
        "gen_ai.system_instructions": SYSTEM_PROMPT,
        "falselift.seed": options.seed,
        "falselift.mode": modeLabel,
        "falselift.budget_at_risk_usd": 12000,
      },
    },
    async (setAgent) => {
      while (true) {
        const forceMemo = turns >= MAX_TURNS;
        if (forceMemo) {
          messages.push({
            role: "user",
            content: "You have reached the analysis limit. Write your final executive memo now, ending with the fenced json decision block.",
          });
        }
        const response = await chatSpan(
          options.client,
          messages,
          forceMemo ? null : AGENT_TOOLS,
          options.seed,
          conversationId,
          modeLabel,
        );
        const usage = response.usage ?? {};
        promptTokens += usage.prompt_tokens ?? 0;
        completionTokens += usage.completion_tokens ?? 0;
        totalTokens += usage.total_tokens ?? (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0);
        const message = response.choices[0]?.message;
        turns += 1;
        const toolCalls = message?.tool_calls ?? [];
        messages.push({
          role: "assistant",
          content: message?.content || "",
          ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
        });
        if (forceMemo || toolCalls.length === 0) {
          memo = message?.content || "";
          stopReason = forceMemo ? "turn_limit" : "memo";
          break;
        }
        for (const call of toolCalls) {
          await runToolSpan(table, call, turns, tests, trace, messages, options.seed, conversationId, modeLabel);
        }
      }
      const totalCost = estimateCostUsd(GROQ_MODEL, promptTokens, completionTokens) ?? 0;
      setAgent("gen_ai.usage.input_tokens", promptTokens);
      setAgent("gen_ai.usage.output_tokens", completionTokens);
      setAgent("gen_ai.usage.total_tokens", totalTokens);
      setAgent("falselift.cost_usd", totalCost);
      setAgent("falselift.tests_run", tests.length);
      setAgent(
        "gen_ai.output.messages",
        JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: memo }] }]),
      );
    },
  );

  const estimatedCostUsd = estimateCostUsd(GROQ_MODEL, promptTokens, completionTokens) ?? 0;

  return {
    memo,
    conversationId,
    trace,
    tests: extractTests(trace),
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostUsd,
    apiRequests: options.client.requests - requestsBefore,
    assistantTurns: turns,
    stopReason,
  };
}

async function chatSpan(
  client: GroqClient,
  messages: GroqMessage[],
  tools: unknown[] | null,
  seed: number,
  conversationId: string,
  modeLabel: string,
) {
  return startTracedSpan(
    {
      name: `chat ${GROQ_MODEL}`,
      op: "gen_ai.chat",
      attributes: {
        "gen_ai.operation.name": "chat",
        "gen_ai.provider.name": "groq",
        "gen_ai.request.model": GROQ_MODEL,
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.conversation.id": conversationId,
        "gen_ai.input.messages": serializeInputMessages(messages),
        "falselift.seed": seed,
        "falselift.mode": modeLabel,
      },
    },
    async (set) => {
      const response = await client.chat(messages, tools);
      const usage = response.usage ?? {};
      const input = usage.prompt_tokens ?? 0;
      const output = usage.completion_tokens ?? 0;
      const cost = estimateCostUsd(response.model ?? GROQ_MODEL, input, output) ?? 0;
      set("gen_ai.usage.input_tokens", input);
      set("gen_ai.usage.output_tokens", output);
      set("gen_ai.usage.total_tokens", usage.total_tokens ?? input + output);
      set("falselift.cost_usd", cost);
      if (response.model) set("gen_ai.response.model", response.model);
      if (response.id) set("gen_ai.response.id", response.id);
      const content = response.choices[0]?.message?.content || "";
      set(
        "gen_ai.output.messages",
        JSON.stringify([{ role: "assistant", parts: [{ type: "text", content }] }]),
      );
      return response;
    },
  );
}

async function runToolSpan(
  table: SessionTable,
  call: GroqToolCall,
  turn: number,
  tests: TestResult[],
  trace: TraceStep[],
  messages: GroqMessage[],
  seed: number,
  conversationId: string,
  modeLabel: string,
) {
  const name = call.function.name;
  const args = parseArgs(call.function.arguments);
  await startTracedSpan(
    {
      name: `execute_tool ${name}`,
      op: "gen_ai.execute_tool",
      attributes: {
        "gen_ai.operation.name": "execute_tool",
        "gen_ai.tool.name": name,
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.conversation.id": conversationId,
        "gen_ai.tool.call.arguments": JSON.stringify(args),
        "falselift.seed": seed,
        "falselift.mode": modeLabel,
      },
    },
    async (set) => {
      const executed = executeTool(table, name, args, tests);
      set("falselift.tests_run", executed.addedTests.length);
      set("gen_ai.tool.call.result", JSON.stringify(executed.compact).slice(0, 4000));
      if (executed.addedTests.length > 0) {
        await emitHypothesisTestSpans(executed.addedTests, {
          seed,
          mode: modeLabel,
          agentName: AGENT_NAME,
          conversationId,
        });
      }
      trace.push({ turn, tool: name, args, result: executed.full });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(executed.compact),
      });
    },
  );
}
