import assert from "node:assert/strict";
import test from "node:test";
import { getAudioNotificationSequence } from "../../src/lib/audioNotifications.js";

test("completion and attention notifications use distinct, bounded tone sequences", () => {
  const complete = getAudioNotificationSequence("complete");
  const attention = getAudioNotificationSequence("attention");
  assert.equal(complete.length, 3);
  assert.equal(attention.length, 3);
  assert.notDeepEqual(complete, attention);
  for (const note of [...complete, ...attention]) {
    assert.ok(note.frequency >= 100 && note.frequency <= 2000);
    assert.ok(note.offset >= 0 && note.offset <= 1);
    assert.ok(note.duration > 0 && note.duration <= 0.3);
  }
});

test("unknown notification types do not produce a sound sequence", () => {
  assert.equal(getAudioNotificationSequence("unknown"), null);
});
