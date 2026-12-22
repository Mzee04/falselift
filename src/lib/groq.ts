export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_MODEL = "openai/gpt-oss-20b";

export type GroqMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: GroqToolCall[];
  tool_call_id?: string;
};

export type GroqToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type GroqChatResponse = {
  id?: string;
  model?: string;
  choices: Array<{
    finish_reason?: string;
    message: {
      role: string;
      content: string | null;
      tool_calls?: GroqToolCall[];
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

export type GroqClientOptions = {
  apiKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class GroqClient {
  private apiKey: string;
  private fetchImpl: typeof fetch;
  private sleep: (ms: number) => Promise<void>;
  private maxAttempts: number;
  requests = 0;

  constructor(options: GroqClientOptions) {
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.maxAttempts = options.maxAttempts ?? 8;
  }

  async chat(messages: GroqMessage[], tools: unknown[] | null): Promise<GroqChatResponse> {
    const body: Record<string, unknown> = {
      model: GROQ_MODEL,
      messages,
      temperature: 0.7,
      max_completion_tokens: 2048,
      include_reasoning: false,
    };
    if (tools) {
      body.tools = tools;
      body.tool_choice = "auto";
      body.parallel_tool_calls = true;
    }

    let lastError = "Groq request failed";
    for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
      const response = await this.fetchImpl(GROQ_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      this.requests += 1;
      const text = await response.text();

      if (response.status === 429 || response.status >= 500) {
        if (/per day|\bRPD\b|\bTPD\b/i.test(text)) {
          throw new Error(`Groq daily limit: ${text.slice(0, 300)}`);
        }
        const retryAfter = Number(response.headers.get("retry-after") || 0);
        const wait = retryAfter > 0 ? retryAfter : 5 * (attempt + 1);
        if (wait > 120) {
          throw new Error(`Groq retry-after ${wait}s is too long: ${text.slice(0, 200)}`);
        }
        lastError = `HTTP ${response.status}: ${text.slice(0, 200)}`;
        await this.sleep(wait * 1000 + 250);
        continue;
      }

      if (response.status === 400 && /tool_use_failed|failed_generation/.test(text)) {
        lastError = `HTTP 400 tool error: ${text.slice(0, 300)}`;
        if (attempt < 5) {
          await this.sleep(2000);
          continue;
        }
      }

      let parsed: GroqChatResponse;
      try {
        parsed = JSON.parse(text) as GroqChatResponse;
      } catch {
        throw new Error(`Groq returned non-JSON (HTTP ${response.status}): ${text.slice(0, 200)}`);
      }
      if (response.status !== 200 || !parsed.choices) {
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
      }

      const remaining = response.headers.get("x-ratelimit-remaining-tokens");
      if (remaining && Number(remaining) < 3000) {
        await this.sleep(20_000);
      }
      return parsed;
    }
    throw new Error(lastError);
  }
}

export function groqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
}
