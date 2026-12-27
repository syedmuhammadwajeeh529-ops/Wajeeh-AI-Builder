import test from "node:test";
import assert from "node:assert/strict";
import { checkpointFiles, pendingCheckpointFiles } from "../../src/lib/generation-checkpoint.js";

test("resume skips only complete approved files and preserves plan order", () => {
  const plan = [{ path: "a.js" }, { path: "b.js" }, { path: "c.js" }];
  const saved = [
    { path: "a.js", kind: "file", content: "export default 1" },
    { path: "b.js", kind: "file", content: "  " },
    { path: "c.js", kind: "folder", content: "not a file" },
    { path: "other.js", kind: "file", content: "not planned" },
  ];
  assert.deepEqual(checkpointFiles(plan, saved).map(f => f.path), ["a.js"]);
  assert.deepEqual(pendingCheckpointFiles(plan, saved).map(f => f.path), ["b.js", "c.js"]);
  assert.deepEqual(pendingCheckpointFiles(plan, []), plan);
});

test("duplicate saved paths do not count twice", () => {
  const plan = [{ path: "a" }];
  const saved = [{ path: "a", kind: "file", content: "one" }, { path: "a", kind: "file", content: "two" }];
  assert.equal(checkpointFiles(plan, saved).length, 1);
  assert.deepEqual(pendingCheckpointFiles(plan, saved), []);
});


test("checkpoint batch persistence updates existing paths and inserts only missing paths", async () => {
  const { checkpointBatchOperations } = await import("../../src/lib/generation-checkpoint.js");
  const batch = [{ path: "a.js", content: "updated" }, { path: "b.js", content: "new" }];
  const saved = [{ id: "file-a", path: "a.js", kind: "file", content: "old" }];
  const operations = checkpointBatchOperations(batch, saved);
  assert.deepEqual(operations.updates, [{ id: "file-a", file: batch[0] }]);
  assert.deepEqual(operations.creates, [batch[1]]);
});
