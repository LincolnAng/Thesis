import { test } from "node:test";
import assert from "node:assert/strict";
import { compatModelFor, guessProvider, resolveProvider, usesCompat } from "./providers.ts";
import { compatChat, compatTools } from "./openai-compat.ts";
import { withOwnerPrices } from "./spend.ts";

test("a key's provider is recognised by how it starts; unknown keys stay with Claude", () => {
  assert.equal(guessProvider("xai-abc"), "grok");
  assert.equal(guessProvider("sk-ant-api03-x"), "claude");
  assert.equal(guessProvider("AIzaSyX"), "gemini");
  assert.equal(guessProvider("sk-or-v1-x"), "openrouter");
  assert.equal(guessProvider("gsk_x"), "groq");
  assert.equal(guessProvider("sk-proj-x"), "openai");
  assert.equal(guessProvider("something"), "claude");
});

test("the provider chosen in Settings wins over the key's look", () => {
  assert.equal(resolveProvider("deepseek", "sk-abc"), "deepseek");
  assert.equal(resolveProvider(null, "xai-abc"), "grok");
  assert.equal(resolveProvider("not-a-provider", "AIza1"), "gemini");
  assert.ok(usesCompat("openai") && !usesCompat("claude") && !usesCompat("grok"));
});

test("everyday work gets the quick model, the rest the stronger one or the model set in Settings", () => {
  assert.equal(compatModelFor("openai", "claude-haiku-5-5", null), "gpt-5-mini");
  assert.equal(compatModelFor("openai", "claude-opus-5-5", null), "gpt-5");
  assert.equal(compatModelFor("openai", "claude-opus-5-5", "gpt-4.1"), "gpt-4.1");
  // A Claude or Grok model left in Settings from before means nothing here.
  assert.equal(compatModelFor("gemini", "claude-opus-5-5", "claude-sonnet-5"), "gemini-2.5-pro");
  // A custom service has no defaults: the model typed in Settings is used for everything.
  assert.equal(compatModelFor("custom", "claude-haiku-5-5", "my-model"), "my-model");
});

test("an OpenAI-style request carries the tools and reads back tool calls and usage", async () => {
  const real = globalThis.fetch;
  let sent: Record<string, unknown> = {};
  let url = "";
  globalThis.fetch = (async (u: string, init: RequestInit) => {
    url = u;
    sent = JSON.parse(String(init.body));
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "business_overview", arguments: '{"period":"this_month"}' } }] } }],
        usage: { prompt_tokens: 120, completion_tokens: 30 },
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  try {
    const r = await compatChat({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1/",
      apiKey: "sk-test",
      model: "gpt-5",
      messages: [{ role: "user", content: "How much did we sell?" }],
      tools: compatTools([{ name: "business_overview", description: "Money for a period", input_schema: { type: "object", properties: {} } }]),
      maxTokens: 500,
    });
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.equal(sent.max_completion_tokens, 500);
    assert.equal(sent.max_tokens, undefined);
    assert.equal((sent.tools as unknown[]).length, 1);
    assert.ok(r.ok);
    assert.deepEqual(r.calls, [{ id: "c1", name: "business_overview", input: { period: "this_month" } }]);
    assert.equal(r.message?.tool_calls?.[0].function.name, "business_overview");
    assert.deepEqual(r.usage, { input_tokens: 120, output_tokens: 30 });
  } finally {
    globalThis.fetch = real;
  }
});

test("a refused key comes back as its status, not a throw", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response("bad key", { status: 401 })) as typeof fetch;
  try {
    const r = await compatChat({ provider: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: "x", model: "m", messages: [], maxTokens: 10 });
    assert.equal(r.ok, false);
    assert.equal(r.status, 401);
  } finally {
    globalThis.fetch = real;
  }
});

test("prices typed in Settings cost a request when the provider doesn't say", () => {
  assert.equal(withOwnerPrices({ input_tokens: 1_000_000, output_tokens: 500_000 }, 2, 8).cost_usd, 6);
  assert.equal(withOwnerPrices({ input_tokens: 10, output_tokens: 10, cost_usd: 0.5 }, 2, 8).cost_usd, 0.5);
  assert.equal(withOwnerPrices({ input_tokens: 10 }, null, null).cost_usd, undefined);
});
