import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getDatabasePool } from "../db.js";
import { readStripeConfig } from "../billing/stripe.js";
import { verifyStripeWebhookSignature } from "../billing/webhook.js";

const router = Router();
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/", webhookLimiter, async (request, response, next) => {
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
    const pool = getDatabasePool();
    const [result] = await pool.execute(
      `INSERT IGNORE INTO stripe_webhook_events
        (event_id, event_type, livemode, event_created_at, status)
       VALUES (?, ?, ?, FROM_UNIXTIME(?), 'received')`,
      [event.id, event.type, event.livemode ? 1 : 0, Number(event.created) || 0],
    );

    return response.status(200).json({
      received: true,
      duplicate: result.affectedRows === 0,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
