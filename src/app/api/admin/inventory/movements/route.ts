import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import {
  listInventoryMovements,
  recordInventoryMovement,
} from "@/lib/services/inventory";

const createMovementSchema = z.object({
  productId: z.string().uuid().optional(),
  lotId: z.string().uuid().optional(),
  movementType: z.enum([
    "RECEPCION",
    "VENTA",
    "ENTREGA_SOCIO",
    "ASIGNACION_SOCIO",
    "DEVOLUCION",
    "MUESTRA_COMERCIAL",
    "REGALO",
    "AJUSTE",
    "MERMA",
    "RESERVA",
    "LIBERACION_RESERVA",
  ]),
  quantityUnits: z.number().int().positive(),
  fromLocationId: z.string().uuid().nullable().optional(),
  toLocationId: z.string().uuid().nullable().optional(),
  fromLocationCode: z.string().nullable().optional(),
  toLocationCode: z.string().nullable().optional(),
  reason: z.string().min(2).max(400),
  observations: z.string().max(1000).nullable().optional(),
  idempotencyKey: z.string().max(120).nullable().optional(),
  compensatesMovementId: z.string().uuid().nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request, ["ADMIN", "OPERADOR"]);
    const sp = request.nextUrl.searchParams;
    const movements = await listInventoryMovements({
      movementType: sp.get("type") || undefined,
      locationId: sp.get("locationId") || undefined,
      lotId: sp.get("lotId") || undefined,
      fromDate: sp.get("from") || undefined,
      toDate: sp.get("to") || undefined,
      limit: sp.get("limit") ? Number(sp.get("limit")) : 150,
    });
    return NextResponse.json({ movements });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = createMovementSchema.parse(body);

    const result = await recordInventoryMovement(parsed, user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
