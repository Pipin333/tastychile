import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { allocateJointConsignment } from "@/lib/services/partners";

const allocateSchema = z.object({
  consignmentId: z.string().uuid(),
  partnerId: z.string().uuid(),
  quantityUnits: z.number().int().positive(),
  notes: z.string().max(600).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = allocateSchema.parse(body);
    const result = await allocateJointConsignment(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
