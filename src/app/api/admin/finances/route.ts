import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { getFinancialOverview } from "@/lib/services/finances";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const sp = request.nextUrl.searchParams;
    const data = await getFinancialOverview(user, {
      fromDate: sp.get("from") || undefined,
      toDate: sp.get("to") || undefined,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(error);
  }
}
