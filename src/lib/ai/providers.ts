/**
 * Which AI answers: the provider chosen under Settings → AI assistant, with its key.
 *
 *   claude      Anthropic's API, through the official SDK (lib/ai/client, /api/agent)
 *   grok        xAI's Responses API (lib/ai/grok)
 *   the rest    any service that speaks the OpenAI-style "chat completions" interface
 *               (lib/ai/openai-compat): OpenAI, Google Gemini, DeepSeek, OpenRouter, Groq,
 *               or a custom address for anything else.
 *
 * Each has a quick model for everyday work (logging a sale, a quick answer) and a stronger one
 * for advice and analysis, the same split the app makes with Claude. A model typed in Settings
 * is used for the stronger work. Pure, so it's safe on both server and browser.
 */

export type ProviderId = "claude" | "grok" | "openai" | "gemini" | "deepseek" | "openrouter" | "groq" | "custom";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  /** What the key usually starts with, as a hint in Settings. */
  keyHint: string;
  /** Where to get a key. */
  keyUrl: string | null;
  /** The OpenAI-style address, for the providers that use it. */
  baseUrl: string | null;
  quickModel: string;
  deepModel: string;
  /** Whether BAi can search the web through it. */
  webSearch: boolean;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  claude: { id: "claude", label: "Claude (Anthropic)", keyHint: "sk-ant-…", keyUrl: "https://console.anthropic.com/", baseUrl: null, quickModel: "claude-haiku-5-5", deepModel: "claude-opus-5-5", webSearch: true },
  grok: { id: "grok", label: "Grok (xAI)", keyHint: "xai-…", keyUrl: "https://console.x.ai/", baseUrl: null, quickModel: "grok-4.20-0309-non-reasoning", deepModel: "grok-4.7", webSearch: true },
  openai: { id: "openai", label: "ChatGPT (OpenAI)", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys", baseUrl: "https://api.openai.com/v1", quickModel: "gpt-5-mini", deepModel: "gpt-5", webSearch: false },
  gemini: { id: "gemini", label: "Gemini (Google)", keyHint: "AIza…", keyUrl: "https://aistudio.google.com/apikey", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", quickModel: "gemini-2.5-flash", deepModel: "gemini-2.5-pro", webSearch: false },
  deepseek: { id: "deepseek", label: "DeepSeek", keyHint: "sk-…", keyUrl: "https://platform.deepseek.com/api_keys", baseUrl: "https://api.deepseek.com", quickModel: "deepseek-chat", deepModel: "deepseek-chat", webSearch: false },
  openrouter: { id: "openrouter", label: "OpenRouter (many models)", keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/keys", baseUrl: "https://openrouter.ai/api/v1", quickModel: "openai/gpt-5-mini", deepModel: "openai/gpt-5", webSearch: false },
  groq: { id: "groq", label: "Groq", keyHint: "gsk_…", keyUrl: "https://console.groq.com/keys", baseUrl: "https://api.groq.com/openai/v1", quickModel: "llama-3.3-70b-versatile", deepModel: "llama-3.3-70b-versatile", webSearch: false },
  custom: { id: "custom", label: "Other (OpenAI-compatible)", keyHint: "", keyUrl: null, baseUrl: null, quickModel: "", deepModel: "", webSearch: false },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export const isProviderId = (v: unknown): v is ProviderId => typeof v === "string" && v in PROVIDERS;

/** The provider a key most likely belongs to, for keys saved before the provider was chosen. */
export function guessProvider(apiKey: string | null | undefined): ProviderId {
  const k = (apiKey ?? "").trim();
  if (k.startsWith("xai-")) return "grok";
  if (k.startsWith("sk-ant-")) return "claude";
  if (k.startsWith("AIza")) return "gemini";
  if (k.startsWith("sk-or-")) return "openrouter";
  if (k.startsWith("gsk_")) return "groq";
  if (k.startsWith("sk-proj-")) return "openai";
  return "claude";
}

/** The provider in use: the one chosen in Settings, or the key's own when none was chosen. */
export function resolveProvider(chosen: string | null | undefined, apiKey: string | null | undefined): ProviderId {
  return isProviderId(chosen) ? chosen : guessProvider(apiKey);
}

/** Whether a provider goes through the OpenAI-style interface. */
export const usesCompat = (p: ProviderId) => p !== "claude" && p !== "grok";

/**
 * The model for a job the code names by its Claude model — the quick one for Haiku's work, the
 * stronger one otherwise — on whichever provider is in use. A model set in Settings for this
 * provider wins for the stronger work.
 */
export function compatModelFor(provider: ProviderId, requested: string | null | undefined, settingsModel: string | null | undefined): string {
  const info = PROVIDERS[provider];
  const own = settingsModel && !/^(claude-|grok-)/.test(settingsModel) ? settingsModel : null;
  const quick = /haiku/.test(requested ?? "");
  if (quick) return info.quickModel || own || "";
  return own || info.deepModel || info.quickModel;
}
