import { isDatabaseConfigured, query } from "./db";
import { seedInitialOperations } from "../../scripts/seed";

let bootstrapPromise: Promise<void> | null = null;
let bootstrapDone = false;

/**
 * Ensures migrations and initial operational seed (including the single master
 * admin from ADMIN_EMAIL + ADMIN_INITIAL_PASSWORD) are applied automatically on
 * first boot in serverless environments like Vercel if the database is empty.
 */
export async function ensureBootstrapped(): Promise<void> {
  if (bootstrapDone || !isDatabaseConfigured()) return;
  if (bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    try {
      // Fast path: check if users table already exists and has at least one admin
      const check = await query<{ count: string }>(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN'"
      );
      if (Number(check.rows[0]?.count ?? 0) > 0) {
        bootstrapDone = true;
        return;
      }
    } catch {
      // Tables likely not migrated yet; fall through to seedInitialOperations
    }

    if (process.env.ADMIN_INITIAL_PASSWORD) {
      await seedInitialOperations();
      bootstrapDone = true;
    }
  })()
    .catch((err) => {
      console.warn("[bootstrap] Auto-bootstrap omitido o pendiente:", err);
    })
    .finally(() => {
      bootstrapPromise = null;
    });

  return bootstrapPromise;
}
