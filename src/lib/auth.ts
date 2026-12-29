import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";

export type UserRole = "ADMIN" | "SOCIO" | "OPERADOR";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  phone: string | null;
  isActive: boolean;
  canRegisterSettlements: boolean;
  partnerId: string | null;
  partnerLocationId: string | null;
}

export const SESSION_COOKIE_NAME = "selvaalta_session";
const SESSION_TTL_DAYS = 7;

/**
 * Hashes a plaintext password using Node's built-in scrypt (memory-hard KDF, zero native deps).
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash using timing-safe comparison.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  const expected = Buffer.from(hexHash, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Computes SHA-256 hash of a session token for database storage.
 */
export function hashSessionToken(token: string): string {
  const secret = process.env.SESSION_SECRET || "selvaalta-local-dev-secret-change-in-prod";
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

/**
 * Creates an authenticated session in PostgreSQL and returns the raw opaque cookie token.
 */
export async function createSession(
  userId: string,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  await query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      userId,
      tokenHash,
      expiresAt.toISOString(),
      meta?.ipAddress ?? null,
      meta?.userAgent ?? null,
    ]
  );

  return { token, expiresAt };
}

/**
 * Revokes an existing session by raw cookie token.
 */
export async function revokeSession(token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  await query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
}

/**
 * Resolves a session token into the authenticated user + optional partner link.
 */
export async function getUserBySessionToken(
  token: string | undefined | null
): Promise<SessionUser | null> {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);

  const res = await query<{
    id: string;
    email: string;
    name: string;
    role: UserRole;
    phone: string | null;
    is_active: boolean;
    can_register_settlements: boolean;
    partner_id: string | null;
    partner_location_id: string | null;
  }>(
    `SELECT
       u.id,
       u.email,
       u.name,
       u.role,
       u.phone,
       u.is_active,
       u.can_register_settlements,
       p.id AS partner_id,
       p.location_id AS partner_location_id
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     LEFT JOIN partners p ON p.user_id = u.id
     WHERE s.token_hash = $1
       AND s.expires_at > NOW()
       AND u.is_active = TRUE
     LIMIT 1`,
    [tokenHash]
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    phone: row.phone,
    isActive: row.is_active,
    canRegisterSettlements: row.can_register_settlements,
    partnerId: row.partner_id,
    partnerLocationId: row.partner_location_id,
  };
}

/**
 * Reads the current authenticated user from Next.js cookies() (Server Components & Route Handlers).
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getUserBySessionToken(token);
}

/**
 * Reads the current authenticated user from a NextRequest (cookie or Bearer header for API tests).
 */
export async function getRequestUser(
  request: NextRequest
): Promise<SessionUser | null> {
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (cookieToken) {
    return getUserBySessionToken(cookieToken);
  }
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return getUserBySessionToken(authHeader.slice(7).trim());
  }
  return null;
}

export class AuthError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Backend authorization guard enforcing authentication and role permissions.
 */
export async function requireAuth(
  request?: NextRequest,
  allowedRoles?: UserRole[]
): Promise<SessionUser> {
  const user = request
    ? await getRequestUser(request)
    : await getCurrentUser();

  if (!user) {
    throw new AuthError("Autenticación requerida.", 401, "UNAUTHORIZED");
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    await logAudit({
      user,
      action: "AUTH_FORBIDDEN",
      entityType: "ROUTE",
      entityId: request?.nextUrl?.pathname ?? "server",
      metadata: { requiredRoles: allowedRoles },
      ipAddress: request?.headers.get("x-forwarded-for") ?? null,
    }).catch(() => {});
    throw new AuthError(
      "No tienes permisos para realizar esta operación.",
      403,
      "FORBIDDEN"
    );
  }

  return user;
}

/**
 * Appends an audit trail record (works inside or outside an active transaction).
 */
export async function logAudit(
  params: {
    user?: Pick<SessionUser, "id" | "email" | "role"> | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    beforeData?: unknown;
    afterData?: unknown;
    metadata?: unknown;
    ipAddress?: string | null;
  },
  client?: PoolClient
): Promise<void> {
  await query(
    `INSERT INTO audit_logs (
       user_id, user_email, user_role, action, entity_type, entity_id,
       before_data, after_data, metadata, ip_address
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      params.user?.id ?? null,
      params.user?.email ?? null,
      params.user?.role ?? null,
      params.action,
      params.entityType,
      params.entityId ?? null,
      params.beforeData !== undefined ? JSON.stringify(params.beforeData) : null,
      params.afterData !== undefined ? JSON.stringify(params.afterData) : null,
      params.metadata !== undefined ? JSON.stringify(params.metadata) : null,
      params.ipAddress ?? null,
    ],
    client
  );
}

/**
 * Authenticates an email + password pair and creates a session atomically.
 */
export async function authenticateWithPassword(
  email: string,
  password: string,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
): Promise<{ user: SessionUser; token: string; expiresAt: Date } | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const res = await query<{
    id: string;
    email: string;
    name: string;
    password_hash: string;
    role: UserRole;
    phone: string | null;
    is_active: boolean;
    can_register_settlements: boolean;
    partner_id: string | null;
    partner_location_id: string | null;
  }>(
    `SELECT
       u.id, u.email, u.name, u.password_hash, u.role, u.phone,
       u.is_active, u.can_register_settlements,
       p.id AS partner_id, p.location_id AS partner_location_id
     FROM users u
     LEFT JOIN partners p ON p.user_id = u.id
     WHERE LOWER(u.email) = $1
     LIMIT 1`,
    [normalizedEmail]
  );

  const row = res.rows[0];
  if (!row || !row.is_active) {
    return null;
  }

  if (!verifyPassword(password, row.password_hash)) {
    return null;
  }

  const user: SessionUser = {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    phone: row.phone,
    isActive: row.is_active,
    canRegisterSettlements: row.can_register_settlements,
    partnerId: row.partner_id,
    partnerLocationId: row.partner_location_id,
  };

  const session = await withTransaction(async (client) => {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(
      Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
    );
    await query(
      `INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        user.id,
        tokenHash,
        expiresAt.toISOString(),
        meta?.ipAddress ?? null,
        meta?.userAgent ?? null,
      ],
      client
    );
    await logAudit(
      {
        user,
        action: "AUTH_LOGIN",
        entityType: "USER",
        entityId: user.id,
        ipAddress: meta?.ipAddress ?? null,
      },
      client
    );
    return { token, expiresAt };
  });

  return { user, ...session };
}
