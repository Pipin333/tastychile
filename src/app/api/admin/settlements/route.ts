import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import {
  listSettlements,
  registerPartnerSettlement,
} from "@/lib/services/partners";

const createSettlementSchema = z.object({
  partnerId: z.string().uuid(),
  amountClp: z.number().positive(),
  paymentMethod: z.enum(["TRANSFERENCIA", "EFECTIVO", "TARJETA", "OTRO"]),
  referenceNumber: z.string().max(120).nullable().optional(),
  settlementDate: z.string().nullable().optional(),
  notes: z.string().max(600).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO"]);
    const settlements = await listSettlements(user);
    return NextResponse.json({ settlements });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO"]);
    const body = await request.json();
    const parsed = createSettlementSchema.parse(body);
    const result = await registerPartnerSettlement(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
