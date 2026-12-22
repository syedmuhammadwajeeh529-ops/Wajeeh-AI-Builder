import mysql from "mysql2/promise.js";

let pool;

function readDatabaseConfig() {
  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;

  if (!host || !user || !database) {
    const error = new Error("MySQL is not configured. Set MYSQL_HOST, MYSQL_USER, and MYSQL_DATABASE in the server environment.");
    error.status = 503;
    error.code = "MYSQL_NOT_CONFIGURED";
    throw error;
  }

  return {
    host,
    port: Number.parseInt(process.env.MYSQL_PORT || "3306", 10),
    user,
    password: process.env.MYSQL_PASSWORD || "",
    database,
    waitForConnections: true,
    connectionLimit: Number.parseInt(process.env.MYSQL_CONNECTION_LIMIT || "10", 10),
    queueLimit: 0,
    charset: "utf8mb4",
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
  };
}

export function getDatabasePool() {
  if (!pool) pool = mysql.createPool(readDatabaseConfig());
  return pool;
}

export async function checkDatabaseConnection() {
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.ping();
  } finally {
    connection.release();
  }
}

export async function closeDatabasePool() {
  if (!pool) return;
  const currentPool = pool;
  pool = undefined;
  await currentPool.end();
}
