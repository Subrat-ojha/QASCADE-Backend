import { setTimeout as delay } from "node:timers/promises";
import type { TokenUsage } from "./types";

export type ToolCall = { id: string; function: { name: string; arguments: string } };

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: unknown;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};

const BASE_URL = process.env.LLM_BASE_URL || "https://opencode.ai/inference/go/openai/v1";
const MODEL = process.env.LLM_MODEL || "glm-5.3-flash";

export const emptyUsage = (): TokenUsage => ({ input: 0, output: 0, calls: 0 });

export async function chat(
  messages: ChatMessage[],
  tools: unknown[],
  sessionId: string,
  signal: AbortSignal,
  /** Accumulates the token usage the provider reports, for cost estimates. */
  usage?: TokenUsage,
  options?: { maxTokens?: number },
): Promise<ChatMessage> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.LLM_API_KEY}`,
        "User-Agent": "qa-agent/0.1",
        "x-opencode-session": `ses_${sessionId}`,
      },
      body: JSON.stringify({ model: MODEL, messages, tools, ...(options?.maxTokens !== undefined && { max_tokens: options.maxTokens }) }),
    });
    if (res.ok) {
      const data = await res.json();
      const reported = data.usage;
      if (usage && reported && typeof reported === "object") {
        usage.input += Number(reported.prompt_tokens) || 0;
        usage.output += Number(reported.completion_tokens) || 0;
        usage.calls++;
      }
      const message = data.choices?.[0]?.message;
      if (!message) throw new Error("The model returned an empty response.");
      return message;
    }
    const body = await res.text();
    if (attempt >= 2 || (res.status !== 429 && res.status < 500)) {
      throw new Error(`Model request failed (${res.status}): ${body.slice(0, 500)}`);
    }
    await delay(2000 * (attempt + 1), undefined, { signal });
  }
}
