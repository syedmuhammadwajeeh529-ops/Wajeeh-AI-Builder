import "dotenv/config";
import express from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { checkDatabaseConnection, closeDatabasePool } from "./db.js";
import { requireSessionUser } from "./auth/session.js";
import { requireSameOrigin } from "./auth/origin.js";
import authRouter from "./routes/auth.js";
import mfaRouter from "./routes/mfa.js";
import mfaLoginRouter from "./routes/mfa-login.js";
import dataRouter from "./routes/data.js";
import aiRouter from "./routes/ai.js";
import usageRouter from "./routes/usage.js";
import billingRouter from "./routes/billing.js";
import stripeWebhookRouter from "./routes/stripe-webhook.js";
import exportsRouter from "./routes/exports.js";
import versionsRouter from "./routes/versions.js";
import entityDefinitionsRouter from "./routes/entity-definitions.js";
import uploadsRouter from "./routes/uploads.js";
import sdkRouter from "./routes/sdk.js";
import providerCredentialsRouter from "./routes/provider-credentials.js";
import diagnosticsRouter from "./routes/diagnostics.js";
import deploymentsRouter from "./routes/deployments.js";
import deploymentSecretsRouter from "./routes/deployment-secrets.js";
import deploymentArtifactsRouter from "./routes/deployment-artifacts.js";
import deploymentExecutionRouter from "./routes/deployment-execution.js";
import deploymentDomainsRouter from "./routes/deployment-domains.js";
import githubRouter from "./routes/github.js";

const app = express();
const port = Number.parseInt(process.env.API_PORT || process.env.PORT || "3001", 10);
const aiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

app.disable("x-powered-by");
app.use(helmet());
// Stripe requires the exact raw request bytes for signature verification.
// Mount this before JSON parsing and same-origin checks because Stripe is a server-to-server caller.
app.use("/api/billing/webhook", express.raw({ type: "application/json", limit: "1mb" }), stripeWebhookRouter);
app.use(express.json({ limit: "2mb" }));
app.use("/api", requireSameOrigin);

app.get("/api/health", (_request, response) => {
  response.json({
    status: "ok",
    service: "wajeeh-ai-builder-api",
    runtime: "node",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/health/database", async (_request, response) => {
  try {
    await checkDatabaseConnection();
    response.json({ status: "ok", database: "mysql" });
  } catch (error) {
    response.status(503).json({
      status: "error",
      database: "mysql",
      message: process.env.NODE_ENV === "production" ? "Database unavailable" : error.message,
    });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/auth/mfa", mfaLoginRouter);
app.use("/api/mfa", requireSessionUser, mfaRouter);
app.use("/api/data", requireSessionUser, dataRouter);
app.use("/api/usage", requireSessionUser, usageRouter);
app.use("/api/billing", requireSessionUser, billingRouter);
app.use("/api/provider-credentials", requireSessionUser, providerCredentialsRouter);
app.use("/api/diagnostics", requireSessionUser, aiLimiter, diagnosticsRouter);
app.use("/api/deployments", requireSessionUser, deploymentsRouter);
app.use("/api/deployment-secrets", requireSessionUser, deploymentSecretsRouter);
app.use("/api/deployment-artifacts", requireSessionUser, deploymentArtifactsRouter);
app.use("/api/deployments", requireSessionUser, deploymentExecutionRouter);
app.use("/api/deployments", requireSessionUser, deploymentDomainsRouter);
app.use("/api/exports", requireSessionUser, exportsRouter);
app.use("/api/versions", requireSessionUser, versionsRouter);
app.use("/api/github", requireSessionUser, githubRouter);
app.use("/api/entity-definitions", requireSessionUser, entityDefinitionsRouter);
app.use("/api/uploads", requireSessionUser, uploadsRouter);
app.use("/api/sdk", requireSessionUser, sdkRouter);
app.use("/api/ai", requireSessionUser, aiLimiter, aiRouter);

app.use("/api", (_request, response) => {
  response.status(404).json({ error: "API route not found" });
});

const distDirectory = resolve(process.cwd(), "dist");
if (existsSync(resolve(distDirectory, "index.html"))) {
  app.use(express.static(distDirectory, { index: false }));
  app.get(/.*/, (_request, response) => {
    response.sendFile(resolve(distDirectory, "index.html"));
  });
}

app.use((error, _request, response, _next) => {
  const status = Number.isInteger(error.status) ? error.status : 500;
  response.status(status).json({
    error: error.code === "EMAIL_NOT_CONFIGURED" ? error.message : (status >= 500 ? "Internal server error" : error.message),
    ...(error.code ? { code: error.code } : {}),
  });
});

const server = app.listen(port, () => {
  process.stdout.write(`Wajeeh AI Builder API listening on http://localhost:${port}\n`);
});

async function shutdown(signal) {
  process.stdout.write(`\nReceived ${signal}. Closing API server...\n`);
  server.close(async () => {
    try {
      await closeDatabasePool();
      process.exit(0);
    } catch (error) {
      process.stderr.write(`Shutdown error: ${error.message}\n`);
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

export { app };
