import { test } from "node:test";
import assert from "node:assert/strict";
import { withSdkBundle } from "../../src/lib/sdk-bundle.js";
const bundle = (files, project) => withSdkBundle(files, project, "sdk source", '{"name":"@wajeehcodes/sdk"}');
test("Node projects use a vendored SDK dependency", () => {
  const input = [{ path: "package.json", content: '{"name":"example"}' }];
  const files = bundle(input, { backend: "Node.js" });
  assert.equal(JSON.parse(files[0].content).dependencies["@wajeehcodes/sdk"], "file:./vendor/wajeeh-sdk");
  assert.ok(files.some((f) => f.path === "vendor/wajeeh-sdk/index.js"));
  assert.equal(input[0].content, '{"name":"example"}');
});
test("static projects include SDK without changing their stack", () => {
  assert.equal(bundle([{ path: "index.html", content: "hello" }], { language: "HTML" }).length, 3);
});
test("conflicting SDK files are not overwritten", () => {
  assert.throws(() => bundle([{ path: "vendor/wajeeh-sdk/index.js", content: "different" }], {}), /conflicts/);
});
