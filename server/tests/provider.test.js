import assert from "node:assert/strict";
import test from "node:test";
import { runCompletion } from "../../src/lib/ai/engine.server.js";

test("routes AI completions through a supported Gemini catalog model with server-side credentials", async () => {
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


test("routes OpenAI requests through its fixed compatible endpoint with server-side credentials and usage", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  let capturedUrl;
  let capturedOptions;
  process.env.OPENAI_API_KEY = "test-openai-key";
  globalThis.fetch = async (url, options) => {
    capturedUrl = String(url);
    capturedOptions = options;
    return Response.json({
      choices: [{ message: { content: "OpenAI adapter ready" } }],
      usage: { prompt_tokens: 31, completion_tokens: 9 },
    });
  };
  let usage;
  try {
    const result = await runCompletion({
      providerKey: "openai",
      model: "gpt-4.1-mini",
      baseUrl: "https://attacker.example/v1",
      prompt: "Return a short health check.",
      responseFormat: "text",
      onUsage: async (value) => { usage = value; },
    });
    assert.equal(result, "OpenAI adapter ready");
    assert.equal(capturedUrl, "https://api.openai.com/v1/chat/completions");
    assert.equal(capturedOptions.headers.Authorization, "Bearer test-openai-key");
    assert.equal(JSON.parse(capturedOptions.body).model, "gpt-4.1-mini");
    assert.deepEqual(usage, {
      providerKey: "openai",
      model: "gpt-4.1-mini",
      inputTokens: 31,
      outputTokens: 9,
      cachedInputTokens: 0,
      totalTokens: 40,
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("routes OpenRouter requests with gateway attribution headers", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  let capturedUrl;
  let capturedOptions;
  process.env.OPENROUTER_API_KEY = "test-openrouter-key";
  globalThis.fetch = async (url, options) => {
    capturedUrl = String(url);
    capturedOptions = options;
    return Response.json({
      choices: [{ message: { content: "OpenRouter adapter ready" } }],
      usage: { prompt_tokens: 12, completion_tokens: 4 },
    });
  };
  try {
    const result = await runCompletion({
      providerKey: "openrouter",
      model: "openrouter/free",
      prompt: "Return a short health check.",
      responseFormat: "text",
    });
    assert.equal(result, "OpenRouter adapter ready");
    assert.equal(capturedUrl, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(capturedOptions.headers.Authorization, "Bearer test-openrouter-key");
    assert.equal(capturedOptions.headers["HTTP-Referer"], "https://builder.wajeehcode.com");
    assert.equal(capturedOptions.headers["X-Title"], "Wajeeh AI Builder");
    assert.equal(JSON.parse(capturedOptions.body).model, "openrouter/free");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
  }
});


test("uses an authenticated user's provider key when no deployment key is configured", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  let authorization;
  globalThis.fetch = async (_url, options) => {
    authorization = options.headers.Authorization;
    return Response.json({
      choices: [{ message: { content: "personal credential used" } }],
    });
  };
  try {
    const result = await runCompletion({
      providerKey: "openai",
      model: "gpt-4.1-mini",
      prompt: "Return a short confirmation.",
      responseFormat: "text",
      userProviderCredentials: { openai: "sk-user-private-key-123" },
    });
    assert.equal(result, "personal credential used");
    assert.equal(authorization, "Bearer sk-user-private-key-123");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});


test("propagates user cancellation to the active provider request without retrying", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => {
      reject(Object.assign(new Error("request aborted"), { name: "AbortError" }));
    }, { once: true });
  });
  try {
    const pending = runCompletion({
      providerKey: "openai",
      model: "gpt-4.1-mini",
      prompt: "This request will be cancelled.",
      responseFormat: "text",
      userProviderCredentials: { openai: "sk-user-private-key-123" },
      signal: controller.signal,
    });
    controller.abort();
    await assert.rejects(pending, { code: "AI_GENERATION_CANCELLED" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("uses GPT-6 reasoning parameters and structured output without unsupported temperature", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return Response.json({
      choices: [{ message: { content: '{"ok":true}' } }],
      usage: { prompt_tokens: 20, completion_tokens: 8 },
    });
  };
  try {
    const result = await runCompletion({
      providerKey: "openai",
      model: "gpt-6.3-astra",
      prompt: "Return JSON.",
      responseFormat: "json",
      schema: { type: "object", properties: { ok: { type: "boolean" } } },
      userProviderCredentials: { openai: "sk-user-private-key-123" },
    });
    assert.deepEqual(result, { ok: true });
    assert.equal(requestBody.model, "gpt-6.3-astra");
    assert.equal(requestBody.reasoning_effort, "low");
    assert.equal("temperature" in requestBody, false);
    assert.deepEqual(requestBody.response_format, { type: "json_object" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("uses Gemini 4 Hydrogen reasoning settings and accounts for hidden thinking tokens", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  let usage;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return Response.json({
      choices: [{ message: { content: "Hydrogen ready" } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 150 },
    });
  };
  try {
    const result = await runCompletion({
      providerKey: "gemini",
      model: "gemini-4-hydrogen",
      prompt: "Return a short confirmation.",
      responseFormat: "text",
      userProviderCredentials: { gemini: "test-gemini-private-key" },
      onUsage: async (value) => { usage = value; },
    });
    assert.equal(result, "Hydrogen ready");
    assert.equal(requestBody.reasoning_effort, "low");
    assert.equal("temperature" in requestBody, false);
    assert.equal(usage.inputTokens, 100);
    assert.equal(usage.outputTokens, 50);
    assert.equal(usage.totalTokens, 150);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("supports Gemini Helium with the stable API model ID and configured thinking level", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  let usage;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return Response.json({
      choices: [{ message: { content: "Helium ready" } }],
      usage: { prompt_tokens: 80, completion_tokens: 25, total_tokens: 120 },
    });
  };
  try {
    const result = await runCompletion({
      providerKey: "gemini",
      model: "gemini-helium",
      prompt: "Return a short confirmation.",
      responseFormat: "text",
      userProviderCredentials: { gemini: "test-gemini-private-key" },
      onUsage: async (value) => { usage = value; },
    });
    assert.equal(result, "Helium ready");
    assert.equal(requestBody.model, "gemini-helium");
    assert.equal(requestBody.reasoning_effort, "medium");
    assert.equal("temperature" in requestBody, false);
    assert.equal(usage.outputTokens, 40);
    assert.equal(usage.totalTokens, 120);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
