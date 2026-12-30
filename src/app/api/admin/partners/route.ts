import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { createPartner, listPartners } from "@/lib/services/partners";

const createPartnerSchema = z.object({
  userId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(150).nullable().optional(),
  email: z.string().trim().email().or(z.literal("")).nullable().optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  promoteOperatorToSocio: z.boolean().optional(),
  canRegisterSettlements: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const result = await listPartners(user);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = createPartnerSchema.parse(body);
    const created = await createPartner(parsed, user);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
