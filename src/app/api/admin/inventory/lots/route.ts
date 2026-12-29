import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { receiveNewLot } from "@/lib/services/inventory";

const createLotSchema = z.object({
  lotCode: z.string().min(2).max(60),
  productId: z.string().uuid().optional(),
  quantityUnits: z.number().int().positive(),
  estimatedTotalCostMinClp: z.number().nonnegative().nullable().optional(),
  estimatedTotalCostMaxClp: z.number().nonnegative().nullable().optional(),
  estimatedUnitCostMinClp: z.number().nonnegative().nullable().optional(),
  estimatedUnitCostMaxClp: z.number().nonnegative().nullable().optional(),
  roastDate: z.string().nullable().optional(),
  receivedAt: z.string().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = createLotSchema.parse(body);
    const result = await receiveNewLot(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
