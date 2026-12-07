import mysql from "mysql2/promise";
import { env } from "./env.js";

export const pool = mysql.createPool({
  ...env.mysql,
  waitForConnections: true,
  queueLimit: 0,
  enableKeepAlive: true,
  decimalNumbers: true,
  timezone: "Z",
});

export async function checkDatabaseConnection() {
  const connection = await pool.getConnection();
  try {
    await connection.query("SELECT 1");
  } finally {
    connection.release();
  }
}
