import { NextRequest, NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";

export async function GET(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) {
      return NextResponse.json({ user: null }, { status: 401 });
    }
    return NextResponse.json({ user });
  } catch (error) {
    return handleApiError(error);
  }
}
