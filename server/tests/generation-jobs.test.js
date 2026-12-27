import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { cancelGenerationJob, startGenerationJob } from "../ai/generation-jobs.js";

test("generation cancellation aborts only the matching owner's active job", () => {
  const jobId = randomUUID();
  const active = startGenerationJob("owner-one", jobId);
  assert.equal(active.signal.aborted, false);

  const otherOwnerCancel = cancelGenerationJob("owner-two", jobId);
  assert.equal(otherOwnerCancel.active, false);
  assert.equal(active.signal.aborted, false);

  const cancelled = cancelGenerationJob("owner-one", jobId);
  assert.deepEqual(cancelled, { cancelled: true, active: true });
  assert.equal(active.signal.aborted, true);
  active.release();

  assert.throws(
    () => startGenerationJob("owner-one", jobId),
    (error) => error.code === "AI_GENERATION_CANCELLED",
  );
});

test("a cancellation request received before the first file batch prevents it from starting", () => {
  const jobId = randomUUID();
  assert.deepEqual(cancelGenerationJob("owner-three", jobId), { cancelled: true, active: false });
  assert.throws(
    () => startGenerationJob("owner-three", jobId),
    (error) => error.code === "AI_GENERATION_CANCELLED",
  );
});

test("a resumed generation uses a fresh job ID after cancellation", () => {
  const oldJobId = randomUUID();
  const oldJob = startGenerationJob("owner-four", oldJobId);
  cancelGenerationJob("owner-four", oldJobId);
  oldJob.release();

  const resumed = startGenerationJob("owner-four", randomUUID());
  assert.equal(resumed.signal.aborted, false);
  resumed.release();
});
