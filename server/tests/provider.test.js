import assert from "node:assert/strict";
import test from "node:test";
import { runCompletion } from "../../src/lib/ai/engine.server.js";

test("routes AI completions through the single Gemini model with server-side credentials", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GEMINI_API_KEY;
  let capturedUrl;
  let capturedOptions;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  globalThis.fetch = async (url, options) => {
    capturedUrl = String(url);
    capturedOptions = options;
    return new Response(JSON.stringify({
      choices: [{ message: { content: '{"ok":true}' } }],
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const result = await runCompletion({
      providerKey: "gemini",
      model: "gemini-3.8-flash",
      baseUrl: "https://attacker.example/v1",
      prompt: "Return a JSON health check.",
      responseFormat: "json",
      schema: {
        type: "object",
        properties: { ok: { type: "boolean" } },
        required: ["ok"],
      },
    });

    assert.deepEqual(result, { ok: true });
    assert.equal(
      capturedUrl,
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    );
    assert.equal(capturedOptions.headers.Authorization, "Bearer test-gemini-key");
    assert.equal(JSON.parse(capturedOptions.body).model, "gemini-3.8-flash");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test("fails clearly when the Gemini server key is missing", async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      runCompletion({
        providerKey: "gemini",
        prompt: "Return a short response.",
        responseFormat: "text",
      }),
      /GEMINI_API_KEY/,
    );
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test("returns provider token usage to the billing callback", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  globalThis.fetch = async () => Response.json({
    choices: [{ message: { content: "hello" } }],
    usage: {
      prompt_tokens: 120,
      completion_tokens: 30,
      prompt_tokens_details: { cached_tokens: 20 },
    },
  });
  let capturedUsage;
  try {
    const result = await runCompletion({
      providerKey: "gemini",
      model: "gemini-3.8-flash",
      prompt: "Say hello.",
      responseFormat: "text",
      onUsage: async (usage) => { capturedUsage = usage; },
    });
    assert.equal(result, "hello");
    assert.deepEqual(capturedUsage, {
      providerKey: "gemini",
      model: "gemini-3.8-flash",
      inputTokens: 120,
      outputTokens: 30,
      cachedInputTokens: 20,
      totalTokens: 150,
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test("does not deliver a billable response when token usage metadata is missing", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  globalThis.fetch = async () => Response.json({
    choices: [{ message: { content: "unmetered response" } }],
  });
  try {
    await assert.rejects(
      runCompletion({
        providerKey: "gemini",
        model: "gemini-3.8-flash",
        prompt: "Say hello.",
        responseFormat: "text",
        onUsage: async () => {},
      }),
      { code: "AI_USAGE_METADATA_MISSING" },
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});


test("live Gemini API smoke test", {
  skip: !process.env.GEMINI_API_KEY && "GEMINI_API_KEY secret is not configured",
}, async () => {
  const result = await runCompletion({
    providerKey: "gemini",
    model: "gemini-3.8-flash",
    system: "You are running a short provider connectivity smoke test.",
    prompt: "Reply with exactly this marker and no other text: WAJEEH_AI_BUILDER_LIVE_SMOKE_OK",
    responseFormat: "text",
  });
  assert.match(String(result), /WAJEEH_AI_BUILDER_LIVE_SMOKE_OK/);
});
