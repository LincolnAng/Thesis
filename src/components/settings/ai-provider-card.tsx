"use client";

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BUTTON } from "@/components/ui/kit";
import { setApiKeyMissing } from "@/lib/store/store";
import { PROVIDERS, PROVIDER_IDS, guessProvider, type ProviderId } from "@/lib/ai/providers";

interface Loaded {
  hasKey: boolean;
  keyPreview: string | null;
  provider: ProviderId;
  model: string | null;
  baseUrl: string | null;
  priceIn: number | null;
  priceOut: number | null;
}

/**
 * Settings → AI assistant: which AI answers, its key and model, and a test.
 *
 * Claude and Grok are built in; ChatGPT, Gemini, DeepSeek, OpenRouter, Groq — or any other
 * service with an OpenAI-style interface, given its address — work through the same chat,
 * tools and logging (lib/ai/providers). The key is kept on the server; only its first and last
 * few characters ever come back here.
 */
export function AiProviderCard() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [provider, setProvider] = useState<ProviderId>("claude");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [priceIn, setPriceIn] = useState("");
  const [priceOut, setPriceOut] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  async function load() {
    try {
      const json = await fetch("/api/settings").then((r) => r.json());
      if (!json.success) return setLoadError(true);
      const next: Loaded = {
        hasKey: json.hasKey,
        keyPreview: json.keyPreview,
        provider: (json.provider as ProviderId) ?? "claude",
        model: json.model ?? null,
        baseUrl: json.baseUrl ?? null,
        priceIn: json.priceIn ?? null,
        priceOut: json.priceOut ?? null,
      };
      setLoaded(next);
      setProvider(next.provider);
      setModel(next.model ?? "");
      setBaseUrl(next.baseUrl ?? "");
      setPriceIn(next.priceIn ? String(next.priceIn) : "");
      setPriceOut(next.priceOut ? String(next.priceOut) : "");
    } catch {
      setLoadError(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  const info = PROVIDERS[provider];
  const changedProvider = loaded !== null && provider !== loaded.provider;
  // A new provider needs its own key; the saved one belongs to the old provider.
  const needsKey = !loaded?.hasKey || changedProvider;
  const typedKeyLooksOtherwise = key.trim() && guessProvider(key) !== provider && guessProvider(key) !== "claude";

  async function save() {
    if (needsKey && !key.trim()) return setMessage({ ok: false, text: `Paste the ${info.label} key first.` });
    if (provider === "custom" && !/^https:\/\/\S+$/.test(baseUrl.trim())) return setMessage({ ok: false, text: "Enter the service's address, starting with https://" });
    if (provider === "custom" && !model.trim()) return setMessage({ ok: false, text: "Enter the model's name, as the service calls it." });
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(key.trim() ? { apiKey: key.trim() } : {}),
          model: model.trim(),
          baseUrl: provider === "custom" ? baseUrl.trim() : "",
          priceIn: Number(priceIn) > 0 ? Number(priceIn) : null,
          priceOut: Number(priceOut) > 0 ? Number(priceOut) : null,
        }),
      }).then((r) => r.json());
      if (!res.success) {
        setMessage({ ok: false, text: res.reason === "invalid_base_url" ? "That address isn't valid — it must start with https://" : "Couldn't save — try again." });
        return;
      }
      setKey("");
      setApiKeyMissing(false);
      setMessage({ ok: true, text: "Saved. Test it below to make sure it answers." });
      await load();
    } catch {
      setMessage({ ok: false, text: "Couldn't reach the server — check the connection and try again." });
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    setMessage(null);
    try {
      const json = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Say OK." }) }).then((r) => r.json());
      if (json.success) setMessage({ ok: true, text: `Working — ${PROVIDERS[loaded?.provider ?? provider].label} answered.` });
      else if (json.reason === "missing_api_key") setMessage({ ok: false, text: "No key is saved yet." });
      else setMessage({ ok: false, text: readable(String(json.detail ?? json.reason ?? "")) });
    } catch {
      setMessage({ ok: false, text: "Couldn't reach the server to test it." });
    } finally {
      setTesting(false);
    }
  }

  const field = "h-10 w-full rounded-lg border border-input bg-transparent px-3 text-[14.5px] outline-none focus:border-cacao";
  const label = "text-[13px] font-semibold text-muted-foreground";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="h-4 w-4" /> AI provider
        </CardTitle>
        <p className="text-[13px] text-muted-foreground">
          Which AI runs BAi, logging from the chat, advice and suggestions. Pick a provider, then paste the API key from your account with them.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {loadError && <p className="text-[13px] text-[var(--status-warning)]">Couldn&apos;t load the saved settings right now. You can still save new ones.</p>}

        <label className="flex flex-col gap-1">
          <span className={label}>Provider</span>
          <select value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)} className={field}>
            {PROVIDER_IDS.map((id) => (
              <option key={id} value={id}>
                {PROVIDERS[id].label}
              </option>
            ))}
          </select>
          <span className="text-[12.5px] text-muted-foreground">
            {info.webSearch ? "Can also look things up on the web." : "Answers from the shop's records and what it knows — no web search."}{" "}
            {info.keyUrl && (
              <a href={info.keyUrl} target="_blank" rel="noreferrer" className="font-semibold text-cacao underline-offset-2 hover:underline">
                Get a key
              </a>
            )}
          </span>
        </label>

        {provider === "custom" && (
          <label className="flex flex-col gap-1">
            <span className={label}>Service address (OpenAI-compatible)</span>
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={field} placeholder="https://api.example.com/v1" />
          </label>
        )}

        <label className="flex flex-col gap-1">
          <span className={label}>API key</span>
          {!needsKey && loaded?.keyPreview ? (
            <span className="flex items-center justify-between gap-2 rounded-lg border border-line/15 px-3 py-2 text-[14px]">
              <span>
                Saved: <span className="font-mono">{loaded.keyPreview}</span>
              </span>
            </span>
          ) : null}
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className={field}
            placeholder={needsKey ? (info.keyHint ? `Paste the key (${info.keyHint})` : "Paste the key") : "Paste a new key to replace it"}
            autoComplete="off"
          />
          {typedKeyLooksOtherwise && (
            <span className="text-[12.5px] text-[var(--status-warning)]">That looks like a {PROVIDERS[guessProvider(key)].label} key — check the provider above.</span>
          )}
        </label>

        <label className="flex flex-col gap-1">
          <span className={label}>Model {provider === "custom" ? "" : "(optional)"}</span>
          <input value={model} onChange={(e) => setModel(e.target.value)} className={field} placeholder={info.deepModel ? `Default: ${info.deepModel}` : "The model's name, as the service calls it"} />
          <span className="text-[12.5px] text-muted-foreground">
            {info.quickModel && info.quickModel !== info.deepModel
              ? `Everyday logging uses ${info.quickModel}; advice and questions use ${model.trim() || info.deepModel}.`
              : "Used for everything BAi does."}
          </span>
        </label>

        {provider !== "claude" && provider !== "grok" && (
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className={label}>Price in (US$ per 1M tokens)</span>
              <input inputMode="decimal" value={priceIn} onChange={(e) => setPriceIn(e.target.value.replace(/[^0-9.]/g, ""))} className={field} placeholder="Optional" />
            </label>
            <label className="flex flex-col gap-1">
              <span className={label}>Price out (US$ per 1M tokens)</span>
              <input inputMode="decimal" value={priceOut} onChange={(e) => setPriceOut(e.target.value.replace(/[^0-9.]/g, ""))} className={field} placeholder="Optional" />
            </label>
            <span className="col-span-2 -mt-1 text-[12.5px] text-muted-foreground">
              For the AI costs tab and the monthly limit. Leave blank to use the app&apos;s estimate (a model it doesn&apos;t know is counted at a high price, to be safe).
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-line/10 pt-3">
          <button type="button" className={BUTTON.primary} onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button type="button" className={BUTTON.secondary} onClick={test} disabled={testing || !loaded?.hasKey}>
            {testing ? "Testing…" : "Test"}
          </button>
          {message && <span className={`text-[13px] ${message.ok ? "text-success" : "text-danger"}`}>{message.text}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

/** The error a provider sent back, in plain words. */
function readable(detail: string): string {
  if (detail.includes("not scoped to a workspace")) return "This Claude key belongs to the whole organization. In the Anthropic Console, open a workspace, create the key there, and paste that one.";
  if (/credit|billing|spending limit|quota/i.test(detail)) return "The key works, but the account is out of credit.";
  if (/40[13]|authentication_error|invalid x-api-key|incorrect api key/i.test(detail)) return "The key was refused — check it's copied fully and belongs to the provider picked above.";
  if (/429/.test(detail)) return "The provider is busy or the account is out of credit. Try again later or check the account.";
  if (/404/.test(detail)) return "The model or address wasn't found — check the model name (and the address, for Other).";
  if (/missing_model/.test(detail)) return "Enter the model's name.";
  if (/missing_base_url/.test(detail)) return "Enter the service's address.";
  if (/timed out|network/.test(detail)) return "Couldn't reach the provider — check the connection and try again.";
  return detail ? `The provider said: ${detail.slice(0, 160)}` : "It didn't answer. Check the key and try again.";
}
