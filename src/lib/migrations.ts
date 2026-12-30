import fs from "node:fs";
import path from "node:path";
import { requirePool } from "./db";
import { BUNDLED_MIGRATIONS } from "./migrations-bundled";

export interface AppliedMigration {
  version: string;
  name: string;
  applied_at: string;
}

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

function loadMigrations(): Array<{ version: string; name: string; sql: string }> {
  if (fs.existsSync(MIGRATIONS_DIR)) {
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    if (files.length > 0) {
      return files.map((file) => ({
        version: file.split("_")[0] || file,
        name: file,
        sql: fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"),
      }));
    }
  }
  // Serverless / Vercel fallback when db/migrations is outside the traced bundle
  return BUNDLED_MIGRATIONS;
}

/**
 * Runs all pending versioned SQL migrations inside per-file transactions.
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

    const migrations = loadMigrations();
    const newlyApplied: string[] = [];
    const alreadyApplied: string[] = [];

    for (const mig of migrations) {
      if (appliedSet.has(mig.version)) {
        alreadyApplied.push(mig.name);
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(mig.sql);
        await client.query(
          "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
          [mig.version, mig.name]
        );
        await client.query("COMMIT");
        newlyApplied.push(mig.name);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(
          `Migration ${mig.name} failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return { applied: newlyApplied, alreadyApplied };
  } finally {
    client.release();
  }
}

let migrationsEnsured = false;
let migrationsPromise: Promise<void> | null = null;

/**
 * Ensures all versioned SQL migrations have been applied once per runtime instance.
 * Safe to invoke from public or admin entry points without duplicating work.
 */
export async function ensureMigrationsApplied(): Promise<void> {
  if (migrationsEnsured) return;
  if (migrationsPromise) return migrationsPromise;

  migrationsPromise = runMigrations()
    .then(() => {
      migrationsEnsured = true;
    })
    .finally(() => {
      migrationsPromise = null;
    });

  return migrationsPromise;
}

