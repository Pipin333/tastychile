import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { logAudit, type SessionUser } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { unitsToKg } from "@/lib/money";
import { PRIMARY_PRODUCT_SKU } from "./pricing";

export type MovementType =
  | "RECEPCION"
  | "VENTA"
  | "ENTREGA_SOCIO"
  | "ASIGNACION_SOCIO"
  | "DEVOLUCION"
  | "MUESTRA_COMERCIAL"
  | "REGALO"
  | "AJUSTE"
  | "MERMA"
  | "RESERVA"
  | "LIBERACION_RESERVA";

export interface RecordMovementInput {
  productId?: string;
  lotId?: string;
  movementType: MovementType;
  quantityUnits: number;
  fromLocationId?: string | null;
  toLocationId?: string | null;
  fromLocationCode?: string | null;
  toLocationCode?: string | null;
  reason: string;
  observations?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  idempotencyKey?: string | null;
  compensatesMovementId?: string | null;
  movementDate?: string | null;
}

export interface InventoryMovementRecord {
  id: string;
  movementCode: string;
  productId: string;
  lotId: string;
  lotCode: string;
  movementType: MovementType;
  quantityUnits: number;
  unitLabel: string;
  weightKg: number;
  fromLocationId: string | null;
  fromLocationCode: string | null;
  fromLocationName: string | null;
  toLocationId: string | null;
  toLocationCode: string | null;
  toLocationName: string | null;
  responsibleUserId: string | null;
  responsibleUserName: string | null;
  movementDate: string;
  reason: string;
  observations: string | null;
  referenceType: string | null;
  referenceId: string | null;
  compensatesMovementId: string | null;
}

function generateCode(prefix: string): string {
  const ts = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export async function resolveLocationId(
  locationId: string | null | undefined,
  locationCode: string | null | undefined,
  client: PoolClient
): Promise<string | null> {
  if (locationId) return locationId;
  if (!locationCode) return null;
  const res = await query<{ id: string }>(
    "SELECT id FROM inventory_locations WHERE code = $1 LIMIT 1",
    [locationCode],
    client
  );
  if (!res.rows[0]) {
    throw new DomainError(
      `Ubicación de inventario no encontrada: ${locationCode}`,
      404,
      "LOCATION_NOT_FOUND"
    );
  }
  return res.rows[0].id;
}

export async function resolveDefaultProductAndLot(
  productId: string | undefined,
  lotId: string | undefined,
  client: PoolClient
): Promise<{ productId: string; lotId: string; unitWeightGrams: number }> {
  let resolvedProductId = productId;
  let unitWeightGrams = 250;

  if (!resolvedProductId) {
    const pRes = await query<{ id: string; unit_weight_grams: number }>(
      "SELECT id, unit_weight_grams FROM products WHERE sku = $1 LIMIT 1",
      [PRIMARY_PRODUCT_SKU],
      client
    );
    if (!pRes.rows[0]) {
      throw new DomainError(
        "Producto principal no encontrado.",
        404,
        "PRODUCT_NOT_FOUND"
      );
    }
    resolvedProductId = pRes.rows[0].id;
    unitWeightGrams = pRes.rows[0].unit_weight_grams;
  } else {
    const pRes = await query<{ id: string; unit_weight_grams: number }>(
      "SELECT id, unit_weight_grams FROM products WHERE id = $1 LIMIT 1",
      [resolvedProductId],
      client
    );
    if (!pRes.rows[0]) {
      throw new DomainError("Producto no encontrado.", 404, "PRODUCT_NOT_FOUND");
    }
    unitWeightGrams = pRes.rows[0].unit_weight_grams;
  }

  let resolvedLotId = lotId;
  if (!resolvedLotId) {
    const lRes = await query<{ id: string }>(
      `SELECT id FROM inventory_lots
       WHERE product_id = $1
       ORDER BY created_at ASC
       LIMIT 1`,
      [resolvedProductId],
      client
    );
    if (!lRes.rows[0]) {
      throw new DomainError("Lote de inventario no encontrado.", 404, "LOT_NOT_FOUND");
    }
    resolvedLotId = lRes.rows[0].id;
  }

  return {
    productId: resolvedProductId,
    lotId: resolvedLotId,
    unitWeightGrams,
  };
}

/**
 * Core atomic inventory ledger engine.
 * - Uses SELECT ... FOR UPDATE row locking on source inventory_balances to prevent negative stock and race conditions.
 * - Supports idempotency keys to guarantee no double deductions on retried orders/requests.
 * - Appends an immutable record to inventory_movements and updates inventory_balances in the SAME transaction.
 */
export async function recordInventoryMovement(
  input: RecordMovementInput,
  actor: Pick<SessionUser, "id" | "email" | "role"> | null,
  externalClient?: PoolClient
): Promise<{
  movementId: string;
  movementCode: string;
  deduplicated: boolean;
  quantityUnits: number;
  weightKg: number;
  fromBalanceAfter: number | null;
  toBalanceAfter: number | null;
}> {
  const execute = async (client: PoolClient) => {
    const qty = Math.floor(Number(input.quantityUnits));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new DomainError(
        "La cantidad de unidades del movimiento debe ser un entero positivo.",
        400,
        "INVALID_QUANTITY"
      );
    }

    if (!input.reason || !input.reason.trim()) {
      throw new DomainError(
        "Todo movimiento de inventario requiere un motivo.",
        400,
        "REASON_REQUIRED"
      );
    }

    // Idempotency guard: prevent double deductions from repeated requests
    if (input.idempotencyKey) {
      const existing = await query<{
        id: string;
        movement_code: string;
        quantity_units: number;
        weight_kg: string;
      }>(
        `SELECT id, movement_code, quantity_units, weight_kg
         FROM inventory_movements
         WHERE idempotency_key = $1
         LIMIT 1`,
        [input.idempotencyKey],
        client
      );
      if (existing.rows[0]) {
        return {
          movementId: existing.rows[0].id,
          movementCode: existing.rows[0].movement_code,
          deduplicated: true,
          quantityUnits: existing.rows[0].quantity_units,
          weightKg: Number(existing.rows[0].weight_kg),
          fromBalanceAfter: null,
          toBalanceAfter: null,
        };
      }
    }

    const { productId, lotId, unitWeightGrams } =
      await resolveDefaultProductAndLot(input.productId, input.lotId, client);

    const fromLocationId = await resolveLocationId(
      input.fromLocationId,
      input.fromLocationCode,
      client
    );
    const toLocationId = await resolveLocationId(
      input.toLocationId,
      input.toLocationCode,
      client
    );

    if (!fromLocationId && !toLocationId) {
      throw new DomainError(
        "El movimiento debe especificar al menos una ubicación de origen o destino.",
        400,
        "MISSING_LOCATIONS"
      );
    }

    if (fromLocationId && toLocationId && fromLocationId === toLocationId) {
      throw new DomainError(
        "La ubicación de origen y destino no pueden ser iguales.",
        400,
        "SAME_SOURCE_AND_DESTINATION"
      );
    }

    const weightKg = unitsToKg(qty, unitWeightGrams);
    const unitLabel = `bolsa_${unitWeightGrams}g`;

    // Lock balance rows in deterministic UUID order to eliminate deadlocks under concurrency
    const locationsToLock = [fromLocationId, toLocationId]
      .filter((id): id is string => Boolean(id))
      .sort();

    for (const locId of locationsToLock) {
      await query(
        `INSERT INTO inventory_balances (product_id, lot_id, location_id, units, weight_kg)
         VALUES ($1, $2, $3, 0, 0)
         ON CONFLICT (product_id, lot_id, location_id) DO NOTHING`,
        [productId, lotId, locId],
        client
      );
    }

    const lockedBalances = new Map<string, { id: string; units: number }>();
    for (const locId of locationsToLock) {
      const balRes = await query<{ id: string; units: number }>(
        `SELECT id, units
         FROM inventory_balances
         WHERE product_id = $1 AND lot_id = $2 AND location_id = $3
         FOR UPDATE`,
        [productId, lotId, locId],
        client
      );
      if (balRes.rows[0]) {
        lockedBalances.set(locId, balRes.rows[0]);
      }
    }

    let fromBalanceAfter: number | null = null;
    let toBalanceAfter: number | null = null;

    if (fromLocationId) {
      const fromBal = lockedBalances.get(fromLocationId);
      const currentUnits = fromBal?.units ?? 0;
      if (currentUnits < qty) {
        throw new DomainError(
          `Stock insuficiente en la ubicación de origen. Disponible: ${currentUnits} bolsas (${unitsToKg(currentUnits, unitWeightGrams)} kg), solicitado: ${qty} bolsas (${weightKg} kg).`,
          409,
          "INSUFFICIENT_STOCK",
          {
            availableUnits: currentUnits,
            requestedUnits: qty,
            fromLocationId,
          }
        );
      }
      fromBalanceAfter = currentUnits - qty;
      await query(
        `UPDATE inventory_balances
         SET units = $1, weight_kg = $2, updated_at = NOW()
         WHERE id = $3`,
        [fromBalanceAfter, unitsToKg(fromBalanceAfter, unitWeightGrams), fromBal!.id],
        client
      );
    }

    if (toLocationId) {
      const toBal = lockedBalances.get(toLocationId);
      const currentUnits = toBal?.units ?? 0;
      toBalanceAfter = currentUnits + qty;
      await query(
        `UPDATE inventory_balances
         SET units = $1, weight_kg = $2, updated_at = NOW()
         WHERE id = $3`,
        [toBalanceAfter, unitsToKg(toBalanceAfter, unitWeightGrams), toBal!.id],
        client
      );
    }

    const movementCode = generateCode("MOV");
    const movementDate = input.movementDate
      ? new Date(input.movementDate).toISOString()
      : new Date().toISOString();

    const insertRes = await query<{ id: string }>(
      `INSERT INTO inventory_movements (
         movement_code, product_id, lot_id, movement_type,
         quantity_units, unit_label, weight_kg,
         from_location_id, to_location_id, responsible_user_id,
         movement_date, reason, observations, reference_type, reference_id,
         idempotency_key, compensates_movement_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id`,
      [
        movementCode,
        productId,
        lotId,
        input.movementType,
        qty,
        unitLabel,
        weightKg,
        fromLocationId,
        toLocationId,
        actor?.id ?? null,
        movementDate,
        input.reason.trim(),
        input.observations?.trim() || null,
        input.referenceType ?? null,
        input.referenceId ?? null,
        input.idempotencyKey ?? null,
        input.compensatesMovementId ?? null,
      ],
      client
    );

    const movementId = insertRes.rows[0].id;

    await logAudit(
      {
        user: actor,
        action: `INVENTORY_${input.movementType}`,
        entityType: "INVENTORY_MOVEMENT",
        entityId: movementId,
        afterData: {
          movementCode,
          movementType: input.movementType,
          quantityUnits: qty,
          weightKg,
          fromLocationId,
          toLocationId,
          fromBalanceAfter,
          toBalanceAfter,
          reason: input.reason.trim(),
        },
      },
      client
    );

    return {
      movementId,
      movementCode,
      deduplicated: false,
      quantityUnits: qty,
      weightKg,
      fromBalanceAfter,
      toBalanceAfter,
    };
  };

  if (externalClient) {
    return execute(externalClient);
  }
  return withTransaction(execute);
}

/**
 * Registers a new coffee lot and records its immutable RECEPCION movement into BODEGA_CENTRAL.
 */
export async function receiveNewLot(
  input: {
    lotCode: string;
    productId?: string;
    quantityUnits: number;
    estimatedTotalCostMinClp?: number | null;
    estimatedTotalCostMaxClp?: number | null;
    estimatedUnitCostMinClp?: number | null;
    estimatedUnitCostMaxClp?: number | null;
    roastDate?: string | null;
    receivedAt?: string | null;
    notes?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede recepcionar nuevos lotes.",
      403,
      "FORBIDDEN"
    );
  }

  return withTransaction(async (client) => {
    const pRes = await query<{ id: string; unit_weight_grams: number }>(
      input.productId
        ? "SELECT id, unit_weight_grams FROM products WHERE id = $1 LIMIT 1"
        : "SELECT id, unit_weight_grams FROM products WHERE sku = $1 LIMIT 1",
      [input.productId || PRIMARY_PRODUCT_SKU],
      client
    );
    if (!pRes.rows[0]) {
      throw new DomainError("Producto no encontrado.", 404, "PRODUCT_NOT_FOUND");
    }

    const { id: productId, unit_weight_grams: unitWeightGrams } = pRes.rows[0];
    const units = Math.floor(input.quantityUnits);
    if (!Number.isFinite(units) || units <= 0) {
      throw new DomainError("Cantidad de bolsas inválida.", 400, "INVALID_QUANTITY");
    }
    const weightKg = unitsToKg(units, unitWeightGrams);

    const lotRes = await query<{ id: string; lot_code: string }>(
      `INSERT INTO inventory_lots (
         lot_code, product_id, initial_units, initial_weight_kg,
         estimated_total_cost_min_clp, estimated_total_cost_max_clp,
         estimated_unit_cost_min_clp, estimated_unit_cost_max_clp,
         cost_is_preliminary, roast_date, received_at, notes, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9, $10, $11, $12)
       RETURNING id, lot_code`,
      [
        input.lotCode.trim(),
        productId,
        units,
        weightKg,
        input.estimatedTotalCostMinClp ?? null,
        input.estimatedTotalCostMaxClp ?? null,
        input.estimatedUnitCostMinClp ?? null,
        input.estimatedUnitCostMaxClp ?? null,
        input.roastDate || null,
        input.receivedAt || new Date().toISOString(),
        input.notes?.trim() || null,
        actor.id,
      ],
      client
    );

    const lot = lotRes.rows[0];

    const movement = await recordInventoryMovement(
      {
        productId,
        lotId: lot.id,
        movementType: "RECEPCION",
        quantityUnits: units,
        fromLocationCode: null,
        toLocationCode: "BODEGA_CENTRAL",
        reason: `Recepción de lote ${lot.lot_code}`,
        observations: input.notes ?? null,
        referenceType: "LOT_RECEIPT",
        referenceId: lot.id,
      },
      actor,
      client
    );

    return {
      lotId: lot.id,
      lotCode: lot.lot_code,
      units,
      weightKg,
      movement,
    };
  });
}

export interface InventorySummaryDTO {
  warehouse: { units: number; weightKg: number };
  partnersConsignment: { units: number; weightKg: number };
  reserved: { units: number; weightKg: number };
  sold: { units: number; weightKg: number };
  consumedSamplesGiftsShrinkage: { units: number; weightKg: number };
  physicalTotal: { units: number; weightKg: number };
  sellableAvailable: { units: number; weightKg: number };
  locations: Array<{
    locationId: string;
    code: string;
    name: string;
    locationType: string;
    partnerId: string | null;
    isSharedPool: boolean;
    units: number;
    weightKg: number;
  }>;
  lots: Array<{
    id: string;
    lotCode: string;
    productId: string;
    initialUnits: number;
    initialWeightKg: number;
    warehouseUnits: number;
    partnersUnits: number;
    reservedUnits: number;
    soldUnits: number;
    costIsPreliminary: boolean;
    estimatedTotalCostMinClp: number | null;
    estimatedTotalCostMaxClp: number | null;
    estimatedUnitCostMinClp: number | null;
    estimatedUnitCostMaxClp: number | null;
    actualTotalCostGrossClp: number | null;
    roastDate: string | null;
    receivedAt: string | null;
    notes: string | null;
  }>;
  reconciliation: {
    isReconciled: boolean;
    discrepancies: Array<{
      locationCode: string;
      balanceUnits: number;
      ledgerUnits: number;
    }>;
  };
}

/**
 * Computes multi-location inventory summary AND verifies live reconciliation
 * between materialized inventory_balances and the immutable inventory_movements ledger.
 */
export async function getInventorySummary(): Promise<InventorySummaryDTO> {
  const locRes = await query<{
    location_id: string;
    code: string;
    name: string;
    location_type: string;
    partner_id: string | null;
    is_shared_pool: boolean;
    units: string;
    weight_kg: string;
  }>(
    `SELECT
       il.id AS location_id,
       il.code,
       il.name,
       il.location_type,
       il.partner_id,
       il.is_shared_pool,
       COALESCE(SUM(ib.units), 0) AS units,
       COALESCE(SUM(ib.weight_kg), 0) AS weight_kg
     FROM inventory_locations il
     LEFT JOIN inventory_balances ib ON ib.location_id = il.id
     WHERE il.is_active = TRUE
     GROUP BY il.id
     ORDER BY il.location_type, il.code`
  );

  let warehouseUnits = 0;
  let partnersUnits = 0;
  let reservedUnits = 0;
  let soldUnits = 0;
  let consumedUnits = 0;

  const locations = locRes.rows.map((r) => {
    const units = Number(r.units);
    const weightKg = Number(r.weight_kg);
    if (r.location_type === "WAREHOUSE") warehouseUnits += units;
    else if (r.location_type === "PARTNER_CONSIGNMENT") partnersUnits += units;
    else if (r.location_type === "RESERVED") reservedUnits += units;
    else if (r.location_type === "SOLD") soldUnits += units;
    else if (r.location_type === "CONSUMED") consumedUnits += units;

    return {
      locationId: r.location_id,
      code: r.code,
      name: r.name,
      locationType: r.location_type,
      partnerId: r.partner_id,
      isSharedPool: r.is_shared_pool,
      units,
      weightKg,
    };
  });

  // Physical inventory on hand = Warehouse + Consignment at Partners + Reserved (not yet delivered/sold)
  const physicalTotalUnits = warehouseUnits + partnersUnits + reservedUnits;

  const lotsRes = await query<{
    id: string;
    lot_code: string;
    product_id: string;
    initial_units: number;
    initial_weight_kg: string;
    cost_is_preliminary: boolean;
    estimated_total_cost_min_clp: string | null;
    estimated_total_cost_max_clp: string | null;
    estimated_unit_cost_min_clp: string | null;
    estimated_unit_cost_max_clp: string | null;
    actual_total_cost_gross_clp: string | null;
    roast_date: Date | null;
    received_at: Date | null;
    notes: string | null;
    warehouse_units: string;
    partners_units: string;
    reserved_units: string;
    sold_units: string;
  }>(
    `SELECT
       l.id,
       l.lot_code,
       l.product_id,
       l.initial_units,
       l.initial_weight_kg,
       l.cost_is_preliminary,
       l.estimated_total_cost_min_clp,
       l.estimated_total_cost_max_clp,
       l.estimated_unit_cost_min_clp,
       l.estimated_unit_cost_max_clp,
       l.actual_total_cost_gross_clp,
       l.roast_date,
       l.received_at,
       l.notes,
       COALESCE(SUM(CASE WHEN il.location_type = 'WAREHOUSE' THEN ib.units ELSE 0 END), 0) AS warehouse_units,
       COALESCE(SUM(CASE WHEN il.location_type = 'PARTNER_CONSIGNMENT' THEN ib.units ELSE 0 END), 0) AS partners_units,
       COALESCE(SUM(CASE WHEN il.location_type = 'RESERVED' THEN ib.units ELSE 0 END), 0) AS reserved_units,
       COALESCE(SUM(CASE WHEN il.location_type = 'SOLD' THEN ib.units ELSE 0 END), 0) AS sold_units
     FROM inventory_lots l
     LEFT JOIN inventory_balances ib ON ib.lot_id = l.id
     LEFT JOIN inventory_locations il ON il.id = ib.location_id
     GROUP BY l.id
     ORDER BY l.created_at DESC`
  );

  // Reconcile every location's balance against immutable inventory_movements ledger
  const ledgerRes = await query<{
    code: string;
    balance_units: string;
    ledger_units: string;
  }>(
    `WITH ledger AS (
       SELECT
         location_id,
         SUM(delta_units) AS net_units
       FROM (
         SELECT to_location_id AS location_id, quantity_units AS delta_units
         FROM inventory_movements
         WHERE to_location_id IS NOT NULL
         UNION ALL
         SELECT from_location_id AS location_id, -quantity_units AS delta_units
         FROM inventory_movements
         WHERE from_location_id IS NOT NULL
       ) m
       GROUP BY location_id
     ),
     bal AS (
       SELECT location_id, SUM(units) AS total_units
       FROM inventory_balances
       GROUP BY location_id
     )
     SELECT
       il.code,
       COALESCE(bal.total_units, 0) AS balance_units,
       COALESCE(ledger.net_units, 0) AS ledger_units
     FROM inventory_locations il
     LEFT JOIN bal ON bal.location_id = il.id
     LEFT JOIN ledger ON ledger.location_id = il.id`
  );

  const discrepancies = ledgerRes.rows
    .filter((r) => Number(r.balance_units) !== Number(r.ledger_units))
    .map((r) => ({
      locationCode: r.code,
      balanceUnits: Number(r.balance_units),
      ledgerUnits: Number(r.ledger_units),
    }));

  return {
    warehouse: { units: warehouseUnits, weightKg: unitsToKg(warehouseUnits) },
    partnersConsignment: {
      units: partnersUnits,
      weightKg: unitsToKg(partnersUnits),
    },
    reserved: { units: reservedUnits, weightKg: unitsToKg(reservedUnits) },
    sold: { units: soldUnits, weightKg: unitsToKg(soldUnits) },
    consumedSamplesGiftsShrinkage: {
      units: consumedUnits,
      weightKg: unitsToKg(consumedUnits),
    },
    physicalTotal: {
      units: physicalTotalUnits,
      weightKg: unitsToKg(physicalTotalUnits),
    },
    // Public sellable availability = stock immediately available in central warehouse
    sellableAvailable: {
      units: warehouseUnits,
      weightKg: unitsToKg(warehouseUnits),
    },
    locations,
    lots: lotsRes.rows.map((l) => ({
      id: l.id,
      lotCode: l.lot_code,
      productId: l.product_id,
      initialUnits: l.initial_units,
      initialWeightKg: Number(l.initial_weight_kg),
      warehouseUnits: Number(l.warehouse_units),
      partnersUnits: Number(l.partners_units),
      reservedUnits: Number(l.reserved_units),
      soldUnits: Number(l.sold_units),
      costIsPreliminary: l.cost_is_preliminary,
      estimatedTotalCostMinClp: l.estimated_total_cost_min_clp
        ? Number(l.estimated_total_cost_min_clp)
        : null,
      estimatedTotalCostMaxClp: l.estimated_total_cost_max_clp
        ? Number(l.estimated_total_cost_max_clp)
        : null,
      estimatedUnitCostMinClp: l.estimated_unit_cost_min_clp
        ? Number(l.estimated_unit_cost_min_clp)
        : null,
      estimatedUnitCostMaxClp: l.estimated_unit_cost_max_clp
        ? Number(l.estimated_unit_cost_max_clp)
        : null,
      actualTotalCostGrossClp: l.actual_total_cost_gross_clp
        ? Number(l.actual_total_cost_gross_clp)
        : null,
      roastDate: l.roast_date ? l.roast_date.toISOString().slice(0, 10) : null,
      receivedAt: l.received_at ? l.received_at.toISOString() : null,
      notes: l.notes,
    })),
    reconciliation: {
      isReconciled: discrepancies.length === 0,
      discrepancies,
    },
  };
}

/**
 * Lists immutable inventory movements with optional filtering.
 */
export async function listInventoryMovements(filters?: {
  movementType?: string;
  locationId?: string;
  lotId?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
}): Promise<InventoryMovementRecord[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters?.movementType) {
    params.push(filters.movementType);
    conditions.push(`im.movement_type = $${params.length}`);
  }
  if (filters?.locationId) {
    params.push(filters.locationId);
    conditions.push(
      `(im.from_location_id = $${params.length} OR im.to_location_id = $${params.length})`
    );
  }
  if (filters?.lotId) {
    params.push(filters.lotId);
    conditions.push(`im.lot_id = $${params.length}`);
  }
  if (filters?.fromDate) {
    params.push(filters.fromDate);
    conditions.push(`im.movement_date >= $${params.length}::timestamptz`);
  }
  if (filters?.toDate) {
    params.push(filters.toDate);
    conditions.push(`im.movement_date <= $${params.length}::timestamptz`);
  }

  const limit = Math.min(500, Math.max(1, filters?.limit ?? 100));
  params.push(limit);

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const res = await query<{
    id: string;
    movement_code: string;
    product_id: string;
    lot_id: string;
    lot_code: string;
    movement_type: MovementType;
    quantity_units: number;
    unit_label: string;
    weight_kg: string;
    from_location_id: string | null;
    from_location_code: string | null;
    from_location_name: string | null;
    to_location_id: string | null;
    to_location_code: string | null;
    to_location_name: string | null;
    responsible_user_id: string | null;
    responsible_user_name: string | null;
    movement_date: Date;
    reason: string;
    observations: string | null;
    reference_type: string | null;
    reference_id: string | null;
    compensates_movement_id: string | null;
  }>(
    `SELECT
       im.id,
       im.movement_code,
       im.product_id,
       im.lot_id,
       il.lot_code,
       im.movement_type,
       im.quantity_units,
       im.unit_label,
       im.weight_kg,
       im.from_location_id,
       fl.code AS from_location_code,
       fl.name AS from_location_name,
       im.to_location_id,
       tl.code AS to_location_code,
       tl.name AS to_location_name,
       im.responsible_user_id,
       u.name AS responsible_user_name,
       im.movement_date,
       im.reason,
       im.observations,
       im.reference_type,
       im.reference_id,
       im.compensates_movement_id
     FROM inventory_movements im
     INNER JOIN inventory_lots il ON il.id = im.lot_id
     LEFT JOIN inventory_locations fl ON fl.id = im.from_location_id
     LEFT JOIN inventory_locations tl ON tl.id = im.to_location_id
     LEFT JOIN users u ON u.id = im.responsible_user_id
     ${whereClause}
     ORDER BY im.movement_date DESC, im.created_at DESC
     LIMIT $${params.length}`,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    movementCode: r.movement_code,
    productId: r.product_id,
    lotId: r.lot_id,
    lotCode: r.lot_code,
    movementType: r.movement_type,
    quantityUnits: r.quantity_units,
    unitLabel: r.unit_label,
    weightKg: Number(r.weight_kg),
    fromLocationId: r.from_location_id,
    fromLocationCode: r.from_location_code,
    fromLocationName: r.from_location_name,
    toLocationId: r.to_location_id,
    toLocationCode: r.to_location_code,
    toLocationName: r.to_location_name,
    responsibleUserId: r.responsible_user_id,
    responsibleUserName: r.responsible_user_name,
    movementDate: r.movement_date.toISOString(),
    reason: r.reason,
    observations: r.observations,
    referenceType: r.reference_type,
    referenceId: r.reference_id,
    compensatesMovementId: r.compensates_movement_id,
  }));
}
