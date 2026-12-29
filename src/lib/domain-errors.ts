import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "./auth";

export class DomainError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(
    message: string,
    status: number = 400,
    code: string = "DOMAIN_ERROR",
    details?: unknown
  ) {
    super(message);
    this.name = "DomainError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Consistent JSON error mapper for Next.js API Route Handlers.
 */
export function handleApiError(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }

  if (error instanceof DomainError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Datos de entrada inválidos.",
        code: "VALIDATION_ERROR",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  // Handle PostgreSQL constraint errors safely without leaking internals
  if (typeof error === "object" && error !== null && "code" in error) {
    const pgErr = error as { code?: string; detail?: string; message?: string };
    if (pgErr.code === "23505") {
      return NextResponse.json(
        {
          error: "Ya existe un registro con ese identificador único.",
          code: "DUPLICATE_ENTRY",
        },
        { status: 409 }
      );
    }
    if (pgErr.code === "23514") {
      return NextResponse.json(
        {
          error: "Operación rechazada por restricción de integridad (ej. stock negativo o monto inválido).",
          code: "CHECK_CONSTRAINT_VIOLATION",
        },
        { status: 409 }
      );
    }
    if (pgErr.code === "23503") {
      return NextResponse.json(
        {
          error: "Referencia inválida a un registro relacionado.",
          code: "FOREIGN_KEY_VIOLATION",
        },
        { status: 400 }
      );
    }
    if (pgErr.code === "40001") {
      return NextResponse.json(
        {
          error: "Conflicto de concurrencia detectado. Por favor reintenta la operación.",
          code: "SERIALIZATION_CONFLICT",
        },
        { status: 409 }
      );
    }
    if (
      pgErr.code === "28P01" ||
      pgErr.code === "28000" ||
      pgErr.code === "ECONNREFUSED" ||
      pgErr.code === "ENOTFOUND" ||
      pgErr.code === "ETIMEDOUT" ||
      pgErr.code === "3D000"
    ) {
      return NextResponse.json(
        {
          error: `No se pudo conectar con la base de datos PostgreSQL (${pgErr.code}). Verifica DATABASE_URL y SSL en Vercel Environment Variables.`,
          code: "DATABASE_CONNECTION_ERROR",
        },
        { status: 503 }
      );
    }
  }

  console.error("[API Error]", error);
  return NextResponse.json(
    {
      error: "Error interno del servidor.",
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}
