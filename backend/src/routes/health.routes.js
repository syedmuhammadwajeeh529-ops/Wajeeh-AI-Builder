import { Router } from "express";
import { checkDatabaseConnection } from "../config/database.js";

const router = Router();

router.get("/", (_request, response) => {
  response.json({
    status: "ok",
    service: "wajeeh-ai-builder-api",
    timestamp: new Date().toISOString(),
  });
});

router.get("/database", async (_request, response) => {
  try {
    await checkDatabaseConnection();
    response.json({ status: "ok", database: "connected" });
  } catch {
    response.status(503).json({
      status: "error",
      database: "unavailable",
      message: "The API could not connect to its configured database.",
    });
  }
});

export default router;
