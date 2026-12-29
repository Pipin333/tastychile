import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import {
  listCommercialSamples,
  registerCommercialSample,
} from "@/lib/services/crm";

const createSampleSchema = z.object({
  customerId: z.string().uuid(),
  quantityUnits: z.number().int().positive(),
  productId: z.string().uuid().optional(),
  lotId: z.string().uuid().optional(),
  feedback: z.string().max(1000).nullable().optional(),
  deliveredAt: z.string().nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request, ["ADMIN", "OPERADOR"]);
    const samples = await listCommercialSamples();
    return NextResponse.json({ samples });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "OPERADOR"]);
    const body = await request.json();
    const parsed = createSampleSchema.parse(body);
    const result = await registerCommercialSample(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
