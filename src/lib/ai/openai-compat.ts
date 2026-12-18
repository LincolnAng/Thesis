import type { ProviderId } from "@/lib/ai/providers";
import type { ToolDef } from "@/lib/ai/grok";

/**
 * One request to a service that speaks the OpenAI-style chat completions interface — OpenAI,
 * Google Gemini, DeepSeek, OpenRouter, Groq, or a custom address. Tools are offered as
 * "functions" and come back as tool calls; the caller runs them and sends the results back
 * (see /api/agent). Never throws: a failure comes back with ok: false and what went wrong.
 */

export interface CompatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface CompatCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface CompatResult {
  ok: boolean;
  /** HTTP status when the service answered with an error; absent when it couldn't be reached. */
  status?: number;
  error?: string;
  text: string;
  calls: CompatCall[];
  /** The assistant's own message, to send back with the tool results. */
  message: CompatMessage | null;
  usage: { input_tokens: number; output_tokens: number; cost_usd?: number };
}

/** The app's tool definitions (Claude's shape) as OpenAI-style functions. */
export function compatTools(tools: ToolDef[]): Record<string, unknown>[] {
  return tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description ?? "", parameters: t.input_schema } }));
}

export async function compatChat(params: {
  provider: ProviderId;
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: CompatMessage[];
  tools?: Record<string, unknown>[];
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<CompatResult> {
  const empty = { text: "", calls: [], message: null, usage: { input_tokens: 0, output_tokens: 0 } };
  if (!params.baseUrl) return { ok: false, error: "missing_base_url", ...empty };
  if (!params.model) return { ok: false, error: "missing_model", ...empty };
  const url = `${params.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    // OpenAI's newer models only take max_completion_tokens; the other services take max_tokens.
    ...(params.provider === "openai" ? { max_completion_tokens: params.maxTokens } : { max_tokens: params.maxTokens }),
    ...(params.tools?.length ? { tools: params.tools, tool_choice: "auto" } : {}),
    // OpenRouter reports what each request cost when asked.
    ...(params.provider === "openrouter" ? { usage: { include: true } } : {}),
  };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${params.apiKey}` },
      body: JSON.stringify(body),
      signal: params.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { ok: false, status: res.status, error: `${params.provider}_error_${res.status}: ${detail.slice(0, 300)}`, ...empty };
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string | null; tool_calls?: { id: string; function?: { name?: string; arguments?: string } }[] } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    const msg = json.choices?.[0]?.message;
    const calls: CompatCall[] = (msg?.tool_calls ?? []).map((c) => {
      let input: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(c.function?.arguments || "{}");
        if (parsed && typeof parsed === "object") input = parsed as Record<string, unknown>;
      } catch {
        // Unreadable arguments: the tool gets nothing and says what's missing.
      }
      return { id: c.id, name: c.function?.name ?? "", input };
    });
    return {
      ok: true,
      text: (msg?.content ?? "").trim(),
      calls,
      message: msg
        ? {
            role: "assistant",
            content: msg.content ?? null,
            ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.function?.name ?? "", arguments: c.function?.arguments ?? "{}" } })) } : {}),
          }
        : null,
      usage: {
        input_tokens: json.usage?.prompt_tokens ?? 0,
        output_tokens: json.usage?.completion_tokens ?? 0,
        ...(typeof json.usage?.cost === "number" ? { cost_usd: json.usage.cost } : {}),
      },
    };
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
    return { ok: false, error: timedOut ? "network_error: request timed out" : `network_error: ${err instanceof Error ? err.message : String(err)}`, ...empty };
  }
}
