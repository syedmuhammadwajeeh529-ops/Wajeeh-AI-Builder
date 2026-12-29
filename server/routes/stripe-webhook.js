import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getDatabasePool } from "../db.js";
import { readStripeConfig } from "../billing/stripe.js";
import { verifyStripeWebhookSignature } from "../billing/webhook.js";
import { syncStripeSubscription } from "../billing/subscriptions.js";

const router = Router();
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

const SUBSCRIPTION_EVENTS = new Set([
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
]);

router.post("/", webhookLimiter, async (request, response, next) => {
  const pool = getDatabasePool();
  let connection;
  try {
    const { webhookSecret } = readStripeConfig();
    if (!webhookSecret) {
      return response.status(503).json({
        error: "Stripe webhook verification is not configured.",
        code: "STRIPE_WEBHOOK_NOT_CONFIGURED",
      });
    }

    const event = verifyStripeWebhookSignature(
      request.body,
      request.get("Stripe-Signature"),
      webhookSecret,
    );
    connection = await pool.getConnection();
    await connection.beginTransaction();
    await connection.execute(
      `INSERT IGNORE INTO stripe_webhook_events
        (event_id, event_type, livemode, event_created_at, status)
       VALUES (?, ?, ?, FROM_UNIXTIME(?), 'received')`,
      [event.id, event.type, event.livemode ? 1 : 0, Number(event.created) || 0],
    );
    const [events] = await connection.execute(
      "SELECT status FROM stripe_webhook_events WHERE event_id = ? FOR UPDATE",
      [event.id],
    );
    if (!events.length) throw new Error("Stripe webhook event could not be recorded.");
    if (events[0].status === "processed") {
      await connection.commit();
      return response.status(200).json({ received: true, duplicate: true });
    }

    if (SUBSCRIPTION_EVENTS.has(event.type)) {
      await syncStripeSubscription(connection, event.data?.object);
    }

    await connection.execute(
      "UPDATE stripe_webhook_events SET status = 'processed', processed_at = CURRENT_TIMESTAMP(3) WHERE event_id = ?",
      [event.id],
    );
    await connection.commit();
    return response.status(200).json({ received: true, duplicate: false });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    return next(error);
  } finally {
    connection?.release();
  }
});

export default router;
