import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { transitionSaleStatus } from "@/lib/services/sales";

const updateSaleStatusSchema = z.object({
  status: z.enum([
    "PENDIENTE",
    "CONFIRMADO",
    "PAGADO",
    "PREPARANDO",
    "DESPACHADO",
    "ENTREGADO",
    "CANCELADO",
  ]),
  paymentMethod: z
    .enum([
      "TRANSFERENCIA",
      "EFECTIVO",
      "TARJETA",
      "WEBPAY",
      "CREDITO_B2B",
      "POR_DEFINIR",
    ])
    .optional(),
  amountPaidClp: z.number().nonnegative().optional(),
  notes: z.string().max(600).optional(),
});

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const { id } = await ctx.params;
    const body = await request.json();
    const parsed = updateSaleStatusSchema.parse(body);
    const result = await transitionSaleStatus(id, parsed, user);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
