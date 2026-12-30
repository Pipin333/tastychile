import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { createUserAccount, listUsers } from "@/lib/services/users";

const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(150),
  password: z.string().min(8).max(128),
  role: z.enum(["ADMIN", "SOCIO", "OPERADOR"]),
  phone: z.string().max(50).nullable().optional(),
  canRegisterSettlements: z.boolean().optional(),
  linkPartnerId: z.string().uuid().nullable().optional(),
  createPartnerProfile: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const users = await listUsers(user);
    return NextResponse.json({ users });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = createUserSchema.parse(body);
    const created = await createUserAccount(parsed, user);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
