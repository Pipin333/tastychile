import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { updateCustomer } from "@/lib/services/crm";

const updateCustomerSchema = z.object({
  commercialName: z.string().min(2).max(200).optional(),
  legalName: z.string().max(200).nullable().optional(),
  rut: z.string().max(25).nullable().optional(),
  contactName: z.string().max(150).nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  email: z.string().email().or(z.literal("")).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  comuna: z.string().max(100).nullable().optional(),
  customerType: z
    .enum([
      "CONSUMIDOR_FINAL",
      "CAFETERIA",
      "RESTAURANTE",
      "HOTEL",
      "EMPRESA",
      "DISTRIBUIDOR",
    ])
    .optional(),
  estimatedMonthlyKg: z.number().nonnegative().nullable().optional(),
  pipelineStage: z
    .enum([
      "PROSPECTO",
      "CONTACTADO",
      "MUESTRA_ENTREGADA",
      "EN_EVALUACION",
      "NEGOCIACION",
      "CLIENTE_ACTIVO",
      "CLIENTE_INACTIVO",
    ])
    .optional(),
  observations: z.string().max(1500).nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request, ["ADMIN", "OPERADOR"]);
    const { id } = await ctx.params;
    const body = await request.json();
    const parsed = updateCustomerSchema.parse(body);
    const updated = await updateCustomer(id, parsed, user);
    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
