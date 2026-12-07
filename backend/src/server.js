import app from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./config/database.js";

const server = app.listen(env.port, env.host, () => {
  console.log(`Wajeeh AI Builder API listening at http://${env.host}:${env.port}`);
});

async function shutdown(signal) {
  console.log(`${signal} received. Shutting down API...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
