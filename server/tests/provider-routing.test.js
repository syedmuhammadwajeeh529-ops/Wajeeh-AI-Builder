import assert from "node:assert/strict";
import test from "node:test";
import { selectProviders, isRetryableProviderError } from "../../src/lib/ai/routing.server.js";
import { runCompletion } from "../../src/lib/ai/engine.server.js";
import { getModelMetadata, getProvider } from "../../src/lib/ai/providers.js";

test("automatic routing uses configured providers in order", () => {
  const env = { AI_PROVIDER_ORDER: "openrouter,gemini,openrouter,openai", OPENROUTER_API_KEY: "test", GEMINI_API_KEY: "test" };
  assert.deepEqual(selectProviders("auto", undefined, env).map(p => p.key), ["openrouter", "gemini"]);
  assert.deepEqual(selectProviders("gemini", undefined, env).map(p => p.key), ["gemini"]);
  assert.throws(() => selectProviders("auto", "model", env));
  assert.throws(() => selectProviders("auto", undefined, {}));
  assert.throws(() => selectProviders("gemini", "unknown", env));
});

test("only transient failures are retryable", () => {
  for (const status of [408, 429, 500, 503, 599]) assert.equal(isRetryableProviderError({ status }), true);
  for (const status of [400, 401, 403, 404]) assert.equal(isRetryableProviderError({ status }), false);
  assert.equal(isRetryableProviderError({ status: 501 }), true);
  assert.equal(isRetryableProviderError({ retryable: true }), true);
  assert.equal(isRetryableProviderError({ retryable: false }), false);
  assert.equal(isRetryableProviderError({ status: 503, retryable: false }), false);
});

test("automatic completion fails over after a rate limit", async () => {
  const oldFetch = globalThis.fetch;
  const old = { GEMINI_API_KEY: process.env.GEMINI_API_KEY, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY, AI_PROVIDER_ORDER: process.env.AI_PROVIDER_ORDER };
  process.env.GEMINI_API_KEY = "test";
  process.env.OPENROUTER_API_KEY = "test";
  process.env.AI_PROVIDER_ORDER = "gemini,openrouter";
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (urls.length === 1) return new Response("rate limited", { status: 429 });
    return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
  };
  try {
    assert.deepEqual(await runCompletion({ providerKey: "auto", prompt: "test", responseFormat: "json" }), { ok: true });
    assert.equal(urls.length, 2);
    assert.match(urls[0], /googleapis/);
    assert.match(urls[1], /openrouter/);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("automatic completion fails over when a provider request times out", async () => {
  const oldFetch = globalThis.fetch;
  const old = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    AI_PROVIDER_ORDER: process.env.AI_PROVIDER_ORDER,
    AI_PROVIDER_TIMEOUT_MS: process.env.AI_PROVIDER_TIMEOUT_MS,
  };
  process.env.GEMINI_API_KEY = "test";
  process.env.OPENROUTER_API_KEY = "test";
  process.env.AI_PROVIDER_ORDER = "gemini,openrouter";
  process.env.AI_PROVIDER_TIMEOUT_MS = "10";
  const urls = [];
  globalThis.fetch = async (url, options) => {
    urls.push(String(url));
    if (urls.length === 1) {
      return new Promise((resolve, reject) => {
        // Keep the test event loop alive while AbortSignal.timeout's unref'd timer fires.
        const keepAlive = setTimeout(() => {}, 50);
        options.signal.addEventListener("abort", () => {
          clearTimeout(keepAlive);
          reject(options.signal.reason);
        }, { once: true });
      });
    }
    return Response.json({ choices: [{ message: { content: '{"recovered":true}' } }] });
  };
  try {
    assert.deepEqual(
      await runCompletion({ providerKey: "auto", prompt: "test", responseFormat: "json" }),
      { recovered: true },
    );
    assert.equal(urls.length, 2);
    assert.match(urls[0], /googleapis/);
    assert.match(urls[1], /openrouter/);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("authentication and validation failures never trigger provider failover", async () => {
  const oldFetch = globalThis.fetch;
  const old = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    AI_PROVIDER_ORDER: process.env.AI_PROVIDER_ORDER,
  };
  process.env.GEMINI_API_KEY = "test";
  process.env.OPENROUTER_API_KEY = "test";
  process.env.AI_PROVIDER_ORDER = "gemini,openrouter";
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("unauthorized", { status: 401 });
  };
  try {
    await assert.rejects(
      runCompletion({ providerKey: "auto", prompt: "test", responseFormat: "text" }),
      { status: 401 },
    );
    assert.equal(calls, 1);
    for (const status of [400, 401, 403, 404, 422]) {
      assert.equal(isRetryableProviderError({ status }), false);
    }
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("billing callback failures never trigger another provider request", async () => {
  const oldFetch = globalThis.fetch;
  const old = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    AI_PROVIDER_ORDER: process.env.AI_PROVIDER_ORDER,
  };
  process.env.GEMINI_API_KEY = "test";
  process.env.OPENROUTER_API_KEY = "test";
  process.env.AI_PROVIDER_ORDER = "gemini,openrouter";
  let calls = 0;
  let callbackCalls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({
      choices: [{ message: { content: "billable result" } }],
      usage: { prompt_tokens: 12, completion_tokens: 8 },
    });
  };
  const billingError = Object.assign(new Error("credit ledger unavailable"), {
    status: 503,
    retryable: true,
    code: "AI_BILLING_ERROR",
  });
  try {
    await assert.rejects(
      runCompletion({
        providerKey: "auto",
        prompt: "test",
        responseFormat: "text",
        onUsage: async () => {
          callbackCalls += 1;
          throw billingError;
        },
      }),
      (error) => error === billingError,
    );
    assert.equal(callbackCalls, 1);
    assert.equal(calls, 1);
    assert.equal(isRetryableProviderError(billingError), false);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("provider failover records usage once from the successful provider only", async () => {
  const oldFetch = globalThis.fetch;
  const old = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    AI_PROVIDER_ORDER: process.env.AI_PROVIDER_ORDER,
  };
  process.env.GEMINI_API_KEY = "test";
  process.env.OPENROUTER_API_KEY = "test";
  process.env.AI_PROVIDER_ORDER = "gemini,openrouter";
  const requests = [];
  const usageRecords = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    if (requests.length === 1) return new Response("temporarily unavailable", { status: 503 });
    return Response.json({
      choices: [{ message: { content: "successful completion" } }],
      usage: {
        prompt_tokens: 15,
        completion_tokens: 7,
        prompt_tokens_details: { cached_tokens: 5 },
      },
    });
  };
  try {
    const result = await runCompletion({
      providerKey: "auto",
      prompt: "test",
      responseFormat: "text",
      onUsage: async (usage) => { usageRecords.push(usage); },
    });
    assert.equal(result, "successful completion");
    assert.equal(requests.length, 2);
    assert.match(requests[0], /googleapis/);
    assert.match(requests[1], /openrouter/);
    assert.equal(usageRecords.length, 1);
    assert.equal(usageRecords[0].providerKey, "openrouter");
    assert.equal(usageRecords[0].inputTokens, 15);
    assert.equal(usageRecords[0].outputTokens, 7);
    assert.equal(usageRecords[0].cachedInputTokens, 5);
    assert.equal(usageRecords[0].totalTokens, 22);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});


test("automatic routing includes providers configured with a user's encrypted key", () => {
  const env = { AI_PROVIDER_ORDER: "openai,openrouter,gemini" };
  assert.deepEqual(
    selectProviders("auto", undefined, env, ["openrouter"]).map((provider) => provider.key),
    ["openrouter"],
  );
});


test("provider catalog exposes supported model capabilities and rejects unknown model IDs", () => {
  const openai = getProvider("openai");
  assert.ok(openai.models.includes("gpt-6.3-astra"));
  assert.ok(openai.models.includes("gpt-6-luna"));
  assert.throws(() => selectProviders("openai", "gpt-6.4-unknown", { OPENAI_API_KEY: "test" }));

  const astra = getModelMetadata("openai", "gpt-6.3-astra");
  assert.equal(astra.contextWindow, 1_050_000);
  assert.equal(astra.supportsStructuredOutputs, true);
  assert.equal(astra.supportsTemperature, false);
  assert.equal(astra.defaultReasoningEffort, "low");
  assert.deepEqual(astra.builderInputModalities, ["text"]);

  const gemini = getProvider("gemini");
  assert.equal(gemini.defaultModel, "gemini-helium");
  assert.ok(gemini.models.includes("gemini-helium"));
  const helium = getModelMetadata("gemini", "gemini-helium");
  assert.equal(helium.contextWindow, 1_048_576);
  assert.ok(helium.inputModalities.includes("video"));
  assert.ok(helium.inputModalities.includes("documents"));
  assert.deepEqual(helium.builderInputModalities, ["text"]);
  assert.equal(helium.defaultReasoningEffort, "medium");
  const hydrogen = getModelMetadata("gemini", "gemini-4-hydrogen");
  assert.equal(hydrogen.contextWindow, 1_048_576);
  assert.ok(hydrogen.inputModalities.includes("image"));
});


test("automatic routing honors the server-computed billable provider allowlist", () => {
  const env = {
    AI_PROVIDER_ORDER: "gemini,openrouter,openai",
    GEMINI_API_KEY: "test",
    OPENROUTER_API_KEY: "test",
    OPENAI_API_KEY: "test",
  };
  assert.deepEqual(
    selectProviders("auto", undefined, env, [], ["gemini", "openai"]).map((provider) => provider.key),
    ["gemini", "openai"],
  );
  assert.throws(
    () => selectProviders("openrouter", undefined, env, [], ["gemini"]),
    { code: "AI_TOKEN_PRICING_UNAVAILABLE" },
  );
});
