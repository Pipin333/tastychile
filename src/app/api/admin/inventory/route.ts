import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { getInventorySummary } from "@/lib/services/inventory";

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request, ["ADMIN", "OPERADOR"]);
    const summary = await getInventorySummary();
    return NextResponse.json(summary);
  } catch (error) {
    return handleApiError(error);
  }
}
