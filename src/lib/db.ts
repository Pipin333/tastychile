import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { DomainError } from "./domain-errors";

function getDatabaseUrl(): string | undefined {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.TASTY_DATABASE_URL,
    process.env.TASTY_POSTGRES_URL,
    process.env.NEON_DATABASE_URL,
    process.env.DATABASE_URL_UNPOOLED,
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.TASTY_POSTGRES_URL_NON_POOLING,
  ];
  for (const val of candidates) {
    if (val && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

const globalForPg = globalThis as unknown as {
  __selvaAltaPgPool?: Pool;
  __selvaAltaPgUrl?: string;
};

/**
 * Returns a singleton PostgreSQL connection pool supporting both local/Docker
 * PostgreSQL and cloud providers (Neon / Vercel Postgres with SSL).
 */
export function getPool(): Pool | null {
  const dbUrl = getDatabaseUrl();
  if (!dbUrl) {
    return null;
  }

  if (globalForPg.__selvaAltaPgPool && globalForPg.__selvaAltaPgUrl === dbUrl) {
    return globalForPg.__selvaAltaPgPool;
  }

  const requiresSsl =
    dbUrl.includes("sslmode=require") ||
    dbUrl.includes("neon.tech") ||
    dbUrl.includes("supabase.co") ||
    dbUrl.includes("vercel-storage.com") ||
    process.env.PGSSLMODE === "require";

  const pool = new Pool({
    connectionString: dbUrl,
    max: Number(process.env.DB_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: requiresSsl ? { rejectUnauthorized: false } : undefined,
  });

  pool.on("error", (err) => {
    console.error("[DB Pool] Unexpected idle client error:", err);
  });

  globalForPg.__selvaAltaPgPool = pool;
  globalForPg.__selvaAltaPgUrl = dbUrl;
  return pool;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getDatabaseUrl());
}

/**
 * Requires an active PostgreSQL pool or throws a clear operational error.
 */
export function requirePool(): Pool {
  const pool = getPool();
  if (!pool) {
    throw new DomainError(
      "Base de datos PostgreSQL no configurada. Define DATABASE_URL (o conecta Neon/Postgres en Vercel) y redespliega.",
      503,
      "DATABASE_NOT_CONFIGURED"
    );
  }
  return pool;
}

/**
 * Executes a parameterized query against the pool or an active transaction client.
 */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: PoolClient
): Promise<QueryResult<T>> {
  const executor = client ?? requirePool();
  return executor.query<T>(text, params);
}

/**
 * Executes a callback inside an ACID PostgreSQL transaction (BEGIN / COMMIT / ROLLBACK).
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  isolationLevel: "READ COMMITTED" | "SERIALIZABLE" = "READ COMMITTED"
): Promise<T> {
  const pool = requirePool();
  const client = await pool.connect();
  try {
    await client.query(`BEGIN ISOLATION LEVEL ${isolationLevel}`);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("[DB] Rollback failed:", rollbackError);
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Closes the global connection pool (useful for CLI scripts and test teardown).
 */
export async function closePool(): Promise<void> {
  if (globalForPg.__selvaAltaPgPool) {
    await globalForPg.__selvaAltaPgPool.end();
    globalForPg.__selvaAltaPgPool = undefined;
    globalForPg.__selvaAltaPgUrl = undefined;
  }
}

/**
 * Backwards-compatible tagged template helper used by existing Mago de Oz Server Actions.
 * Converts tagged template expressions into parameterized PostgreSQL queries ($1, $2, ...).
 */
export async function queryDatabase(
  strings: TemplateStringsArray,
  ...values: unknown[]
): Promise<QueryResultRow[]> {
  const pool = getPool();
  if (!pool) {
    console.warn(
      "[DB] No DATABASE_URL found. Running legacy Server Action in Mago de Oz simulated mode."
    );
    return [];
  }

  let text = "";
  for (let i = 0; i < strings.length; i++) {
    text += strings[i];
    if (i < values.length) {
      text += `$${i + 1}`;
    }
  }

  const res = await pool.query(text, values);
  return res.rows;
}

export const sql = queryDatabase;
