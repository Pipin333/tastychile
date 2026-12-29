import { isDatabaseConfigured, query } from "./db";
import { DomainError } from "./domain-errors";
import { runMigrations } from "./migrations";
import { seedInitialOperations } from "../../scripts/seed";

let bootstrapPromise: Promise<void> | null = null;
let bootstrapDone = false;

/**
 * Ensures migrations and initial operational seed (including the single master
 * admin from ADMIN_EMAIL + ADMIN_INITIAL_PASSWORD) are applied automatically on
 * first boot in serverless environments like Vercel if the database is empty.
 * Throws actionable DomainErrors (never silent 500s) when env variables are missing.
 */
export async function ensureBootstrapped(): Promise<void> {
  if (bootstrapDone) return;

  if (!isDatabaseConfigured()) {
    throw new DomainError(
      "Base de datos PostgreSQL no configurada en el servidor. Configura DATABASE_URL (o conecta Neon/Postgres en Vercel) y redespliega.",
      503,
      "DATABASE_NOT_CONFIGURED"
    );
  }

  if (bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    let hasAdmin = false;
    try {
      const check = await query<{ count: string }>(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN' AND is_active = TRUE"
      );
      hasAdmin = Number(check.rows[0]?.count ?? 0) > 0;
    } catch {
      // Tables likely do not exist yet; run versioned migrations now.
      await runMigrations();
      const recheck = await query<{ count: string }>(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN' AND is_active = TRUE"
      );
      hasAdmin = Number(recheck.rows[0]?.count ?? 0) > 0;
    }

    if (hasAdmin) {
      bootstrapDone = true;
      return;
    }

    const initialPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
    if (!initialPassword || initialPassword.length < 8) {
      throw new DomainError(
        "Falta configurar la variable de entorno ADMIN_INITIAL_PASSWORD (mínimo 8 caracteres) en Vercel → Settings → Environment Variables y redesplegar para activar la cuenta maestra felipe@selvaalta.cl.",
        503,
        "ADMIN_BOOTSTRAP_PASSWORD_MISSING"
      );
    }

    await seedInitialOperations({
      adminPassword: initialPassword,
    });
    bootstrapDone = true;
  })().finally(() => {
    bootstrapPromise = null;
  });

  return bootstrapPromise;
}
