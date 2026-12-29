import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { createSalesChannel, listSalesChannels } from "@/lib/services/sales";

const createChannelSchema = z.object({
  code: z.string().min(2).max(40),
  name: z.string().min(2).max(100),
  description: z.string().max(300).optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const channels = await listSalesChannels();
    return NextResponse.json({ channels });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = createChannelSchema.parse(body);
    const channel = await createSalesChannel(parsed, user);
    return NextResponse.json({ channel }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
