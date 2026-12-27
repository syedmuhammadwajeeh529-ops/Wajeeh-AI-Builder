import assert from "node:assert/strict";
import test from "node:test";
import { createZip } from "../../src/lib/Zip.js";

function readEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endOffset = bytes.length - 22;
  assert.equal(view.getUint32(endOffset, true), 0x06054b50);
  const count = view.getUint16(endOffset + 10, true);
  let offset = view.getUint32(endOffset + 16, true);
  const entries = [];

  for (let index = 0; index < count; index += 1) {
    assert.equal(view.getUint32(offset, true), 0x02014b50);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 46, offset + 46 + nameLength));
    const localOffset = view.getUint32(offset + 42, true);
    assert.equal(view.getUint32(localOffset, true), 0x04034b50);
    entries.push(name);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

test("project ZIP contains every source path, including Unicode names", async () => {
  const archive = createZip([
    { path: "src/App.jsx", content: "export default 1;" },
    { path: "docs/ملاحظات.md", content: "مرحبا" },
  ]);
  const bytes = new Uint8Array(await archive.arrayBuffer());
  assert.equal(archive.type, "application/zip");
  assert.deepEqual(readEntries(bytes), ["src/App.jsx", "docs/ملاحظات.md"]);
});

test("project ZIP rejects empty archives and unsafe relative paths", () => {
  assert.throws(() => createZip([]), /At least one file/);
  for (const path of [
    "../secrets.txt",
    "src\\..\\secrets.txt",
    "/etc/passwd",
    "\\server\\share\\file.txt",
    "C:\\Windows\\win.ini",
    "src//App.jsx",
    "src/./App.jsx",
    "src/file.txt/",
    "src/\0file.txt",
  ]) {
    assert.throws(() => createZip([{ path, content: "no" }]), /safe, relative file path/, path);
  }
});

test("project ZIP rejects duplicate paths instead of creating ambiguous archive entries", () => {
  assert.throws(
    () => createZip([
      { path: "src/App.jsx", content: "first" },
      { path: "src\\App.jsx", content: "second" },
    ]),
    /Duplicate ZIP entry path: src\/App.jsx/,
  );
});
