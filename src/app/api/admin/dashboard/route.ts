import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import {
  getDashboardMetrics,
  type DashboardPeriod,
} from "@/lib/services/dashboard";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const sp = request.nextUrl.searchParams;
    const period = (sp.get("period") || "all") as DashboardPeriod;
    const from = sp.get("from");
    const to = sp.get("to");

    const data = await getDashboardMetrics(user, { period, from, to });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(error);
  }
}
