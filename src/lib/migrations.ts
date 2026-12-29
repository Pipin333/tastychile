import fs from "node:fs";
import path from "node:path";
import { requirePool } from "./db";

export interface AppliedMigration {
  version: string;
  name: string;
  applied_at: string;
}

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

/**
 * Runs all pending versioned SQL migrations in db/migrations/ inside per-file transactions.
 */
export async function runMigrations(): Promise<{
  applied: string[];
  alreadyApplied: string[];
}> {
  const pool = requirePool();
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existingRes = await client.query<{ version: string }>(
      "SELECT version FROM schema_migrations ORDER BY version ASC"
    );
    const appliedSet = new Set(existingRes.rows.map((r) => r.version));

    if (!fs.existsSync(MIGRATIONS_DIR)) {
      throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
    }

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const newlyApplied: string[] = [];
    const alreadyApplied: string[] = [];

    for (const file of files) {
      const version = file.split("_")[0] || file;
      if (appliedSet.has(version)) {
        alreadyApplied.push(file);
        continue;
      }

      const fullPath = path.join(MIGRATIONS_DIR, file);
      const sqlContent = fs.readFileSync(fullPath, "utf8");

      await client.query("BEGIN");
      try {
        await client.query(sqlContent);
        await client.query(
          "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
          [version, file]
        );
        await client.query("COMMIT");
        newlyApplied.push(file);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(
          `Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return { applied: newlyApplied, alreadyApplied };
  } finally {
    client.release();
  }
}
