import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  authenticateWithPassword,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { handleApiError } from "@/lib/domain-errors";

const loginSchema = z.object({
  email: z.string().email("Correo electrónico inválido."),
  password: z.string().min(1, "Debe ingresar su contraseña."),
});

export async function POST(request: NextRequest) {
  try {
    await ensureBootstrapped();
    const body = await request.json();
    const parsed = loginSchema.parse(body);

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
    const userAgent = request.headers.get("user-agent") || null;

    const auth = await authenticateWithPassword(parsed.email, parsed.password, {
      ipAddress,
      userAgent,
    });

    if (!auth) {
      return NextResponse.json(
        { error: "Credenciales inválidas o cuenta inactiva.", code: "INVALID_CREDENTIALS" },
        { status: 401 }
      );
    }

    const response = NextResponse.json({
      user: {
        id: auth.user.id,
        email: auth.user.email,
        name: auth.user.name,
        role: auth.user.role,
        partnerId: auth.user.partnerId,
        canRegisterSettlements: auth.user.canRegisterSettlements,
      },
    });

    const isHttps =
      request.nextUrl.protocol === "https:" ||
      request.headers.get("x-forwarded-proto") === "https";

    response.cookies.set(SESSION_COOKIE_NAME, auth.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production" && isHttps,
      path: "/",
      expires: auth.expiresAt,
    });

    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
