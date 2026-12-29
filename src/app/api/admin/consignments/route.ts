import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { deliverConsignment } from "@/lib/services/partners";

const deliverSchema = z.object({
  partnerId: z.string().uuid().nullable().optional(),
  jointPartnerIds: z.array(z.string().uuid()).optional(),
  quantityUnits: z.number().int().positive(),
  productId: z.string().uuid().optional(),
  lotId: z.string().uuid().optional(),
  reason: z.string().max(400).optional(),
  observations: z.string().max(1000).nullable().optional(),
  idempotencyKey: z.string().max(120).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = deliverSchema.parse(body);
    const result = await deliverConsignment(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
