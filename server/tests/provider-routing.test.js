import assert from "node:assert/strict";
import test from "node:test";
import { selectProviders, isRetryableProviderError } from "../../src/lib/ai/routing.server.js";
import { runCompletion } from "../../src/lib/ai/engine.server.js";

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
