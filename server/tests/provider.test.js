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
      model: "browser-supplied-invalid-model",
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
