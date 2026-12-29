import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { updateUserAccount } from "@/lib/services/users";

const updateUserSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  role: z.enum(["ADMIN", "SOCIO", "OPERADOR"]).optional(),
  isActive: z.boolean().optional(),
  canRegisterSettlements: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
  linkPartnerId: z.string().uuid().nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const { id } = await ctx.params;
    const body = await request.json();
    const parsed = updateUserSchema.parse(body);
    const result = await updateUserAccount(id, parsed, user);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
