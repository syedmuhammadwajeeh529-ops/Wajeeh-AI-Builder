import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import healthRoutes from "./routes/health.routes.js";

const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || env.corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("Origin is not allowed by CORS"));
  },
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));

app.get("/", (_request, response) => {
  response.json({
    name: "Wajeeh AI Builder API",
    version: "0.1.0",
    docs: "API documentation will be added as endpoints are implemented.",
  });
});

app.use("/api/health", healthRoutes);

app.use((request, response) => {
  response.status(404).json({
    error: "NOT_FOUND",
    message: `No route found for ${request.method} ${request.path}`,
  });
});

app.use((error, _request, response, _next) => {
  if (env.nodeEnv !== "production") {
    console.error(error);
  }
  response.status(500).json({
    error: "INTERNAL_SERVER_ERROR",
    message: "An unexpected server error occurred.",
  });
});

export default app;
