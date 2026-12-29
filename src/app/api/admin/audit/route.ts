import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { listAuditLogs } from "@/lib/services/users";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const limit = Number(request.nextUrl.searchParams.get("limit") || 100);
    const logs = await listAuditLogs(user, limit);
    return NextResponse.json({ logs });
  } catch (error) {
    return handleApiError(error);
  }
}
