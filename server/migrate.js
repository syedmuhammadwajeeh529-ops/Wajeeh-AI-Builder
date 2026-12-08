import "dotenv/config";
import { readFile } from "node:fs/promises";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getDatabasePool, closeDatabasePool } from "./db.js";

const root = dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = join(root, "..", "migrations");

async function runMigrations() {
  const pool = getDatabasePool();
  await pool.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename VARCHAR(255) NOT NULL PRIMARY KEY,
    applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);

  const files = (await readdir(migrationsDirectory))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
    .sort();

  for (const filename of files) {
    const [applied] = await pool.execute("SELECT filename FROM schema_migrations WHERE filename = ?", [filename]);
    if (applied.length) {
      process.stdout.write(`Skipping ${filename} (already applied)\n`);
      continue;
    }

    const source = await readFile(join(migrationsDirectory, filename), "utf8");
    const statements = source
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);

    process.stdout.write(`Applying ${filename}\n`);
    for (const statement of statements) await pool.query(statement);
    await pool.execute("INSERT INTO schema_migrations (filename) VALUES (?)", [filename]);
  }

  process.stdout.write("MySQL migrations are up to date.\n");
}

try {
  await runMigrations();
} catch (error) {
  process.stderr.write(`MySQL migration failed: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  await closeDatabasePool();
}
