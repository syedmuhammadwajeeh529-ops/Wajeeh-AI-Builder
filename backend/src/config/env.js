import "dotenv/config";

const required = ["MYSQL_HOST", "MYSQL_DATABASE", "MYSQL_USER"];

for (const name of required) {
  if (!process.env[name]?.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
}

const parsePort = (value, fallback, name) => {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid ${name}`);
  }
  return parsed;
};

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV ?? "development",
  host: process.env.API_HOST ?? "127.0.0.1",
  port: parsePort(process.env.API_PORT, 4000, "API_PORT"),
  mysql: {
    host: process.env.MYSQL_HOST,
    port: parsePort(process.env.MYSQL_PORT, 3306, "MYSQL_PORT"),
    database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD ?? "",
    connectionLimit: parsePort(process.env.MYSQL_CONNECTION_LIMIT, 10, "MYSQL_CONNECTION_LIMIT"),
  },
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3000,http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
});
