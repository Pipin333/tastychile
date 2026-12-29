import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { getPartnerDetail } from "@/lib/services/partners";

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const { id } = await ctx.params;
    const detail = await getPartnerDetail(id, user);
    return NextResponse.json(detail);
  } catch (error) {
    return handleApiError(error);
  }
}
