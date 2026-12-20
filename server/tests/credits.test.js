import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import { consumeMessageCredit, consumeZipDownload, consumeIntegrationCredits, getMessageCreditSummary, refundIntegrationCredits, refundMessageCredit } from "../credits.js";
import { getUtcCreditPeriods } from "../credits.js";

test("message credit periods use UTC calendar days and months", () => {
  assert.deepEqual(getUtcCreditPeriods(new Date("2026-12-20T23:59:59.000Z")), {
    today: "2026-12-20",
    monthStart: "2026-12-01",
    monthEnd: "2026-12-31",
    dayResetAt: "2026-12-21T00:00:00.000Z",
    monthResetAt: "2027-01-01T00:00:00.000Z",
  });
  assert.deepEqual(getUtcCreditPeriods(new Date("2027-01-01T00:00:00.000Z")), {
    today: "2027-01-01",
    monthStart: "2027-01-01",
    monthEnd: "2027-01-31",
    dayResetAt: "2027-01-02T00:00:00.000Z",
    monthResetAt: "2027-02-01T00:00:00.000Z",
  });
  assert.deepEqual(getUtcCreditPeriods(new Date("2028-02-29T12:00:00.000Z")), {
    today: "2028-02-29",
    monthStart: "2028-02-01",
    monthEnd: "2028-02-29",
    dayResetAt: "2028-03-01T00:00:00.000Z",
    monthResetAt: "2028-03-01T00:00:00.000Z",
  });
});

test("message credits enforce the Free daily cap, idempotency and refunds", async (t) => {
  const pool = getDatabasePool();
  const userId = randomUUID();
  const email = `credit-test-${userId}@example.invalid`;
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active')",
    [userId, email, email],
  );
  t.after(async () => {
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await closeDatabasePool();
  });

  await consumeMessageCredit(userId, "credit-test-first");
  const duplicate = await consumeMessageCredit(userId, "credit-test-first");
  assert.equal(duplicate.already_consumed, true);
  let summary = await getMessageCreditSummary(userId);
  assert.equal(summary.daily.used, 1);
  assert.equal(summary.monthly.used, 1);

  await Promise.all(Array.from({ length: 5 }, () => consumeMessageCredit(userId, "credit-test-concurrent")));
  summary = await getMessageCreditSummary(userId);
  assert.equal(summary.daily.used, 2, "Concurrent retries with one key must charge once");

  for (let index = 2; index < 25; index += 1) {
    await consumeMessageCredit(userId, `credit-test-${index}`);
  }
  summary = await getMessageCreditSummary(userId);
  assert.equal(summary.daily.used, 25);
  assert.equal(summary.daily.remaining, 0);
  assert.equal(summary.monthly.used, 25);

  await assert.rejects(
    consumeMessageCredit(userId, "credit-test-over-limit"),
    (error) => error.code === "DAILY_MESSAGE_LIMIT_REACHED" && error.status === 429,
  );

  const refund = await refundMessageCredit(userId, "credit-test-first");
  assert.equal(refund.refunded, true);
  const duplicateRefund = await refundMessageCredit(userId, "credit-test-first");
  assert.equal(duplicateRefund.already_refunded, true);
  summary = await getMessageCreditSummary(userId);
  assert.equal(summary.daily.used, 24);
  assert.equal(summary.monthly.used, 24);

  await consumeZipDownload(userId, "zip-credit-test-first");
  const duplicateZip = await consumeZipDownload(userId, "zip-credit-test-first");
  assert.equal(duplicateZip.already_consumed, true);
  for (let index = 1; index < 50; index += 1) {
    await consumeZipDownload(userId, `zip-credit-test-${index}`);
  }
  summary = await getMessageCreditSummary(userId);
  assert.equal(summary.zip_downloads.limit, 50);
  assert.equal(summary.zip_downloads.used, 50);
  assert.equal(summary.zip_downloads.remaining, 0);
  await assert.rejects(
    consumeZipDownload(userId, "zip-credit-test-over-limit"),
    (error) => error.code === "MONTHLY_ZIP_DOWNLOAD_LIMIT_REACHED" && error.status === 429,
  );

  const integrationCharge = await consumeIntegrationCredits(userId, 390, "integration-credit-test-first", { type: "image_generation", id: "test-image" });
  assert.equal(integrationCharge.remaining, 10);
  const duplicateIntegration = await consumeIntegrationCredits(userId, 390, "integration-credit-test-first");
  assert.equal(duplicateIntegration.already_consumed, true);
  await assert.rejects(
    consumeIntegrationCredits(userId, 11, "integration-credit-test-over-limit"),
    (error) => error.code === "MONTHLY_INTEGRATION_CREDITS_EXHAUSTED" && error.details.remaining === 10,
  );
  const integrationRefund = await refundIntegrationCredits(userId, "integration-credit-test-first");
  assert.equal(integrationRefund.refunded, true);
  const duplicateIntegrationRefund = await refundIntegrationCredits(userId, "integration-credit-test-first");
  assert.equal(duplicateIntegrationRefund.already_refunded, true);
  summary = await getMessageCreditSummary(userId);
  assert.equal(summary.integration.limit, 400);
  assert.equal(summary.integration.used, 0);
  assert.equal(summary.integration.remaining, 400);
});
