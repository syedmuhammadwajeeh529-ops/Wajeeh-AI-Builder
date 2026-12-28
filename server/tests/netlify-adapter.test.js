import assert from "node:assert/strict";
import test from "node:test";
import { deployToNetlify } from "../deployments/netlify.js";

test("Netlify adapter uploads an immutable ZIP and returns only deployment metadata", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ id: "deploy-123", state: "ready", ssl_url: "https://site.netlify.app" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await deployToNetlify({
      siteId: "site-123",
      token: "test-token",
      archive: Buffer.from("zip-bytes"),
    });
    assert.equal(result.providerDeploymentId, "deploy-123");
    assert.equal(result.deploymentUrl, "https://site.netlify.app");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.netlify.com/api/v1/sites/site-123/deploys");
    assert.equal(calls[0].options.method, "POST");
    assert.equal(calls[0].options.headers.authorization, "Bearer test-token");
    assert.equal(calls[0].options.headers["content-type"], "application/zip");
    assert.equal(Buffer.from(calls[0].options.body).toString(), "zip-bytes");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Netlify adapter polls asynchronous processing until the deployment is ready", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    const body = calls === 1
      ? { id: "deploy-456", state: "processing" }
      : { id: "deploy-456", state: "ready", deploy_url: "https://preview.netlify.app" };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  try {
    const result = await deployToNetlify({ siteId: "site-456", token: "test-token", archive: Buffer.from("zip") });
    assert.equal(calls, 2);
    assert.equal(result.deploymentUrl, "https://preview.netlify.app");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Netlify adapter fails safely for authentication, site, and unsupported configuration errors", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await assert.rejects(
      deployToNetlify({ siteId: "x", token: "token", archive: Buffer.from("zip") }),
      { code: "NETLIFY_SITE_ID_INVALID" },
    );
    globalThis.fetch = async () => new Response("private provider detail", { status: 401 });
    await assert.rejects(
      deployToNetlify({ siteId: "site-123", token: "token", archive: Buffer.from("zip") }),
      { code: "NETLIFY_AUTH_FAILED" },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
