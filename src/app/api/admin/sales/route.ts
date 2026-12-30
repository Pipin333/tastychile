import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import { createSale, listSales } from "@/lib/services/sales";

const createSaleSchema = z.object({
  saleType: z.enum(["B2C", "B2B"]),
  channelCode: z.string().min(2).max(40),
  customerId: z.string().uuid().nullable().optional(),
  customerName: z.string().max(200).optional(),
  partnerId: z.string().uuid().nullable().optional(),
  sourceLocationId: z.string().uuid().nullable().optional(),
  sourceLocationCode: z.string().nullable().optional(),
  status: z
    .enum([
      "PENDIENTE",
      "CONFIRMADO",
      "PAGADO",
      "PREPARANDO",
      "DESPACHADO",
      "ENTREGADO",
    ])
    .optional(),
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
  authorizedDiscountClp: z.number().nonnegative().optional(),
  discountReason: z.string().max(400).nullable().optional(),
  shippingClp: z.number().nonnegative().optional(),
  saleDate: z.string().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  idempotencyKey: z.string().max(120).nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid().optional(),
        lotId: z.string().uuid().optional(),
        quantityUnits: z.number().int().positive(),
        grind: z.string().max(80).optional(),
        tierCode: z.enum(["UNIT_250G", "PACK_1KG", "PACK_3KG"]).optional(),
      })
    )
    .min(1),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const sp = request.nextUrl.searchParams;
    const sales = await listSales(user, {
      status: sp.get("status") || undefined,
      channelCode: sp.get("channel") || undefined,
      saleType: sp.get("saleType") || undefined,
      partnerId: sp.get("partnerId") || undefined,
      fromDate: sp.get("from") || undefined,
      toDate: sp.get("to") || undefined,
      limit: sp.get("limit") ? Number(sp.get("limit")) : 150,
    });
    return NextResponse.json({ sales });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const body = await request.json();
    const parsed = createSaleSchema.parse(body);
    const result = await createSale(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
