import assert from "node:assert/strict";
import test from "node:test";
import { selectProviders } from "../../src/lib/ai/routing.server.js";
import { runCompletion } from "../../src/lib/ai/engine.server.js";

const envKeys = ["GEMINI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY", "AI_PROVIDER_ORDER"];

async function withProviderEnvironment(values, callback) {
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  for (const key of envKeys) {
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  try {
    await callback();
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("automatic routing preserves configured order, removes duplicates, and skips missing credentials", () => {
  const env = {
    AI_PROVIDER_ORDER: "openrouter,gemini,openrouter,openai,gemini",
    OPENROUTER_API_KEY: "test",
    GEMINI_API_KEY: " ",
  };
  assert.deepEqual(selectProviders("auto", undefined, env).map(({ key }) => key), ["openrouter"]);
});

test("explicit provider selection stays pinned and does not fail over", async () => {
  await withProviderEnvironment({
    GEMINI_API_KEY: "test",
    OPENROUTER_API_KEY: "test",
    AI_PROVIDER_ORDER: "gemini,openrouter",
  }, async () => {
    const requests = [];
    globalThis.fetch = async (url) => {
      requests.push(String(url));
      return new Response("Gemini unavailable", { status: 503 });
    };

    await assert.rejects(
      runCompletion({ providerKey: "gemini", prompt: "test", responseFormat: "text" }),
      (error) => error.status === 503,
    );
    assert.equal(requests.length, 1);
    assert.match(requests[0], /googleapis/);
  });
});

test("automatic routing tries providers in order and returns the final provider error when all fail", async () => {
  await withProviderEnvironment({
    GEMINI_API_KEY: "test",
    OPENROUTER_API_KEY: "test",
    AI_PROVIDER_ORDER: "gemini,openrouter",
  }, async () => {
    const requests = [];
    globalThis.fetch = async (url) => {
      requests.push(String(url));
      return requests.length === 1
        ? new Response("Gemini unavailable", { status: 503 })
        : new Response("OpenRouter rate limited", { status: 429 });
    };

    await assert.rejects(
      runCompletion({ providerKey: "auto", prompt: "test", responseFormat: "text" }),
      (error) => error.status === 429 && /HTTP 429/.test(error.message),
    );
    assert.equal(requests.length, 2);
    assert.match(requests[0], /googleapis/);
    assert.match(requests[1], /openrouter/);
  });
});

test("a non-retryable provider response stops the automatic chain immediately", async () => {
  await withProviderEnvironment({
    GEMINI_API_KEY: "test",
    OPENROUTER_API_KEY: "test",
    AI_PROVIDER_ORDER: "gemini,openrouter",
  }, async () => {
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      return new Response("Forbidden", { status: 403 });
    };

    await assert.rejects(
      runCompletion({ providerKey: "auto", prompt: "test", responseFormat: "text" }),
      (error) => error.status === 403,
    );
    assert.equal(requests, 1);
  });
});

test("automatic routing reports a clear configuration error when no provider credentials exist", () => {
  assert.throws(
    () => selectProviders("auto", undefined, { AI_PROVIDER_ORDER: "gemini,openrouter" }),
    /No AI provider is configured/,
  );
});
