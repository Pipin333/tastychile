import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { listPartners } from "@/lib/services/partners";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const result = await listPartners(user);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
