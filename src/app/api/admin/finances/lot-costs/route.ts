import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { registerLotCost } from "@/lib/services/finances";

const lotCostSchema = z.object({
  lotId: z.string().uuid().optional(),
  distributeAcrossLotIds: z.array(z.string().uuid()).optional(),
  category: z.enum([
    "COMPRA_CAFE",
    "FLETE_INTERNACIONAL",
    "ADUANA_ARANCEL",
    "IVA_IMPORTACION",
    "TRANSPORTE_LOCAL",
    "EMPAQUE",
    "TUESTE",
    "OTRO_COSTO_LOTE",
  ]),
  description: z.string().min(2).max(400),
  amountClp: z.number().positive(),
  amountMode: z.enum(["NET", "GROSS"]).default("GROSS"),
  applyIva: z.boolean().optional(),
  isPreliminary: z.boolean().optional(),
  isPaid: z.boolean().optional(),
  documentRef: z.string().max(120).nullable().optional(),
  incurredAt: z.string().nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = lotCostSchema.parse(body);
    const result = await registerLotCost(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
