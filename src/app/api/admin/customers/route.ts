import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { createCustomer, listCustomers } from "@/lib/services/crm";

const createCustomerSchema = z.object({
  customerType: z.enum([
    "CONSUMIDOR_FINAL",
    "CAFETERIA",
    "RESTAURANTE",
    "HOTEL",
    "EMPRESA",
    "DISTRIBUIDOR",
  ]),
  commercialName: z.string().min(2).max(200),
  legalName: z.string().max(200).nullable().optional(),
  rut: z.string().max(25).nullable().optional(),
  contactName: z.string().max(150).nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  email: z.string().email().or(z.literal("")).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  comuna: z.string().max(100).nullable().optional(),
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

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request, ["ADMIN", "OPERADOR"]);
    const sp = request.nextUrl.searchParams;
    const isB2BParam = sp.get("isB2B");
    const result = await listCustomers({
      isB2B:
        isB2BParam === "true"
          ? true
          : isB2BParam === "false"
            ? false
            : undefined,
      pipelineStage: sp.get("stage") || undefined,
      customerType: sp.get("type") || undefined,
      search: sp.get("search") || undefined,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "OPERADOR"]);
    const body = await request.json();
    const parsed = createCustomerSchema.parse(body);
    const created = await createCustomer(parsed, user);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
