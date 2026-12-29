import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { registerOperationalExpense } from "@/lib/services/finances";

const expenseSchema = z.object({
  category: z.enum([
    "LOGISTICA_DESPACHO",
    "MARKETING",
    "EMPAQUE_ENVIO",
    "PLATAFORMA_TI",
    "ADMINISTRACION",
    "COMISIONES",
    "OTRO",
  ]),
  description: z.string().min(2).max(400),
  amountClp: z.number().positive(),
  amountMode: z.enum(["NET", "GROSS"]).default("GROSS"),
  applyIva: z.boolean().optional(),
  isPaid: z.boolean().optional(),
  documentRef: z.string().max(120).nullable().optional(),
  incurredAt: z.string().nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = expenseSchema.parse(body);
    const result = await registerOperationalExpense(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
