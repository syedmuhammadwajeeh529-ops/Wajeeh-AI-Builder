import assert from "node:assert/strict";
import test from "node:test";
import { buildPreviewHtml, findEntryHtml } from "../../src/lib/preview.js";

test("findEntryHtml prefers the root index file", () => {
  assert.equal(findEntryHtml([
    { path: "docs/guide.html", kind: "file" },
    { path: "index.html", kind: "file" },
    { path: "src/index.html", kind: "file" },
  ]), "index.html");
});

test("buildPreviewHtml inlines local CSS and JavaScript for static browser previews", () => {
  const html = buildPreviewHtml([
    { path: "index.html", kind: "file", content: '<!doctype html><html><head><link rel="stylesheet" href="css/site.css"></head><body><script src="js/app.js"></script></body></html>' },
    { path: "css/site.css", kind: "file", content: "body { color: green; }" },
    { path: "js/app.js", kind: "file", content: "document.body.dataset.ready = 'yes';" },
  ]);
  assert.match(html, /<style>\s*body \{ color: green; \}/);
  assert.match(html, /<script>\s*document\.body\.dataset\.ready/);
  assert.doesNotMatch(html, /src="js\/app\.js"/);
});

test("buildPreviewHtml returns null when no HTML entry exists", () => {
  assert.equal(buildPreviewHtml([{ path: "main.py", kind: "file", content: "print('hello')" }]), null);
});
