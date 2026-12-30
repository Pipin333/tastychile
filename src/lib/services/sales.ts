import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { logAudit, type SessionUser } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { roundMoney, splitGrossCLP, unitsToKg } from "@/lib/money";
import {
  getActivePricing,
  PRIMARY_PRODUCT_SKU,
  resolveSaleLinePricing,
  type PricingTierCode,
} from "./pricing";
import {
  recordInventoryMovement,
  resolveDefaultProductAndLot,
} from "./inventory";

export type SaleStatus =
  | "PENDIENTE"
  | "CONFIRMADO"
  | "PAGADO"
  | "PREPARANDO"
  | "DESPACHADO"
  | "ENTREGADO"
  | "CANCELADO";

export type PaymentMethod =
  | "TRANSFERENCIA"
  | "EFECTIVO"
  | "TARJETA"
  | "WEBPAY"
  | "CREDITO_B2B"
  | "POR_DEFINIR";

export const RECOGNIZED_SALE_STATUSES = new Set<SaleStatus>([
  "CONFIRMADO",
  "PAGADO",
  "PREPARANDO",
  "DESPACHADO",
  "ENTREGADO",
]);

function generateOperationNumber(): string {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `VTA-${year}-${rand}`;
}

async function getLotEstimatedUnitCost(
  lotId: string,
  client: PoolClient
): Promise<number> {
  const res = await query<{
    initial_units: number;
    actual_total_cost_gross_clp: string | null;
    estimated_unit_cost_min_clp: string | null;
    estimated_unit_cost_max_clp: string | null;
    cost_is_preliminary: boolean;
  }>(
    `SELECT initial_units, actual_total_cost_gross_clp,
            estimated_unit_cost_min_clp, estimated_unit_cost_max_clp,
            cost_is_preliminary
     FROM inventory_lots
     WHERE id = $1`,
    [lotId],
    client
  );

  const row = res.rows[0];
  if (!row) return 0;

  if (!row.cost_is_preliminary && row.actual_total_cost_gross_clp && row.initial_units > 0) {
    return roundMoney(Number(row.actual_total_cost_gross_clp) / row.initial_units);
  }

  const min = Number(row.estimated_unit_cost_min_clp ?? 0);
  const max = Number(row.estimated_unit_cost_max_clp ?? 0);
  if (min > 0 && max > 0) return roundMoney((min + max) / 2);
  return roundMoney(min || max || 0);
}

export interface CreateSaleInput {
  saleType: "B2C" | "B2B";
  channelCode: string;
  customerId?: string | null;
  customerName?: string;
  partnerId?: string | null;
  sourceLocationId?: string | null;
  sourceLocationCode?: string | null;
  status?: SaleStatus;
  paymentMethod?: PaymentMethod;
  authorizedDiscountClp?: number;
  discountReason?: string | null;
  shippingClp?: number;
  saleDate?: string | null;
  notes?: string | null;
  idempotencyKey?: string | null;
  legacyOrderNumber?: string | null;
  items: Array<{
    productId?: string;
    lotId?: string;
    quantityUnits: number;
    grind?: string;
    tierCode?: PricingTierCode;
  }>;
}

/**
 * Creates a B2C or B2B order/sale with strict centralized pricing, RBAC enforcement,
 * row-locked inventory transitions, and idempotency protection.
 * - PENDIENTE orders reserve stock (source -> RESERVADO) and are NOT counted as recognized sales.
 * - CONFIRMADO/PAGADO/PREPARANDO/DESPACHADO/ENTREGADO orders sell stock (source -> VENDIDO)
 *   and ARE counted as recognized sales.
 * - SOCIO users can ONLY sell from their own consignment stock (or their shared consignment pool),
 *   cannot apply unauthorized discounts, and cannot modify centralized unit prices.
 */
export async function createSale(
  input: CreateSaleInput,
  actor: SessionUser | null
) {
  if (!input.items || input.items.length === 0) {
    throw new DomainError(
      "La venta debe incluir al menos un ítem.",
      400,
      "EMPTY_SALE_ITEMS"
    );
  }

  return withTransaction(async (client) => {
    // 1. Idempotency check
    if (input.idempotencyKey) {
      const existing = await query<{
        id: string;
        operation_number: string;
        total_clp: string;
        status: SaleStatus;
        is_recognized_sale: boolean;
      }>(
        `SELECT id, operation_number, total_clp, status, is_recognized_sale
         FROM sales
         WHERE idempotency_key = $1
         LIMIT 1`,
        [input.idempotencyKey],
        client
      );
      if (existing.rows[0]) {
        return {
          id: existing.rows[0].id,
          operationNumber: existing.rows[0].operation_number,
          totalClp: roundMoney(existing.rows[0].total_clp),
          status: existing.rows[0].status,
          isRecognizedSale: existing.rows[0].is_recognized_sale,
          deduplicated: true,
        };
      }
    }

    // 2. Enforce RBAC rules for SOCIO
    let partnerId = input.partnerId ?? null;
    let channelCode = input.channelCode;
    const authorizedDiscountClp = roundMoney(input.authorizedDiscountClp ?? 0);

    if (actor?.role === "SOCIO") {
      if (!actor.partnerId) {
        throw new DomainError(
          "Tu usuario de socio no está vinculado a una ficha de socio.",
          403,
          "PARTNER_PROFILE_MISSING"
        );
      }
      if (partnerId && partnerId !== actor.partnerId) {
        await logAudit(
          {
            user: actor,
            action: "AUTH_FORBIDDEN",
            entityType: "SALE",
            metadata: { attemptedPartnerId: partnerId },
          },
          client
        );
        throw new DomainError(
          "No puedes registrar ventas en nombre de otro socio.",
          403,
          "FORBIDDEN_PARTNER_ACCESS"
        );
      }
      partnerId = actor.partnerId;
      channelCode = "VENTA_SOCIO";
      if (authorizedDiscountClp > 0) {
        throw new DomainError(
          "Los socios no pueden modificar precios ni aplicar descuentos no autorizados.",
          403,
          "PARTNER_PRICE_MODIFICATION_FORBIDDEN"
        );
      }
    }

    if (authorizedDiscountClp < 0) {
      throw new DomainError(
        "El descuento autorizado no puede ser negativo.",
        400,
        "INVALID_DISCOUNT"
      );
    }

    if (authorizedDiscountClp > 0 && actor?.role !== "ADMIN") {
      throw new DomainError(
        "Solo un administrador puede autorizar descuentos sobre el precio centralizado.",
        403,
        "DISCOUNT_REQUIRES_ADMIN"
      );
    }

    // Validate channel exists
    const chRes = await query<{ code: string }>(
      "SELECT code FROM sales_channels WHERE code = $1 AND is_active = TRUE LIMIT 1",
      [channelCode],
      client
    );
    if (!chRes.rows[0]) {
      throw new DomainError(
        `Canal de venta inválido o inactivo: ${channelCode}`,
        400,
        "INVALID_CHANNEL"
      );
    }

    // 3. Resolve customer snapshot
    const customerId = input.customerId ?? null;
    let customerName = input.customerName?.trim() || "";
    if (customerId) {
      const cRes = await query<{ id: string; commercial_name: string }>(
        "SELECT id, commercial_name FROM customers WHERE id = $1 LIMIT 1",
        [customerId],
        client
      );
      if (!cRes.rows[0]) {
        throw new DomainError("Cliente no encontrado.", 404, "CUSTOMER_NOT_FOUND");
      }
      customerName = customerName || cRes.rows[0].commercial_name;
    }
    if (!customerName) {
      customerName = input.saleType === "B2B" ? "Cliente B2B" : "Consumidor Final";
    }

    // 4. Resolve total units & source location
    const totalRequestedUnits = input.items.reduce(
      (sum, it) => sum + Math.floor(Number(it.quantityUnits) || 0),
      0
    );
    if (totalRequestedUnits <= 0) {
      throw new DomainError("Cantidad total inválida.", 400, "INVALID_QUANTITY");
    }

    let sourceLocationId: string;
    if (partnerId) {
      // Determine partner's dedicated location and any joint consignment pools they belong to
      const pRes = await query<{ id: string; location_id: string | null }>(
        "SELECT id, location_id FROM partners WHERE id = $1 LIMIT 1",
        [partnerId],
        client
      );
      const partnerRow = pRes.rows[0];
      if (!partnerRow || !partnerRow.location_id) {
        throw new DomainError("Socio o ubicación de socio no encontrada.", 404, "PARTNER_NOT_FOUND");
      }

      const allowedPoolRes = await query<{ destination_location_id: string }>(
        `SELECT DISTINCT destination_location_id
         FROM consignments
         WHERE is_joint_delivery = TRUE AND $1::uuid = ANY(joint_partner_ids)`,
        [partnerId],
        client
      );
      const allowedLocationIds = new Set<string>([
        partnerRow.location_id,
        ...allowedPoolRes.rows.map((r) => r.destination_location_id),
      ]);

      if (input.sourceLocationId) {
        if (!allowedLocationIds.has(input.sourceLocationId)) {
          throw new DomainError(
            "La ubicación de origen no corresponde al inventario asignado a este socio.",
            403,
            "FORBIDDEN_LOCATION"
          );
        }
        sourceLocationId = input.sourceLocationId;
      } else {
        // Prefer partner's dedicated location if it has enough stock; otherwise fall back to their joint pool
        const ownBalRes = await query<{ units: string }>(
          "SELECT COALESCE(SUM(units), 0) AS units FROM inventory_balances WHERE location_id = $1",
          [partnerRow.location_id],
          client
        );
        if (Number(ownBalRes.rows[0]?.units ?? 0) >= totalRequestedUnits) {
          sourceLocationId = partnerRow.location_id;
        } else {
          // Check joint pools containing this partner
          let matchedPool: string | null = null;
          for (const poolLocId of allowedLocationIds) {
            if (poolLocId === partnerRow.location_id) continue;
            const poolBal = await query<{ units: string }>(
              "SELECT COALESCE(SUM(units), 0) AS units FROM inventory_balances WHERE location_id = $1",
              [poolLocId],
              client
            );
            if (Number(poolBal.rows[0]?.units ?? 0) >= totalRequestedUnits) {
              matchedPool = poolLocId;
              break;
            }
          }
          sourceLocationId = matchedPool ?? partnerRow.location_id;
        }
      }
    } else {
      // Warehouse / direct sale
      if (input.sourceLocationId) {
        sourceLocationId = input.sourceLocationId;
      } else {
        const code = input.sourceLocationCode || "BODEGA_CENTRAL";
        const locRes = await query<{ id: string }>(
          "SELECT id FROM inventory_locations WHERE code = $1 LIMIT 1",
          [code],
          client
        );
        if (!locRes.rows[0]) {
          throw new DomainError(
            `Ubicación de inventario no encontrada: ${code}`,
            404,
            "LOCATION_NOT_FOUND"
          );
        }
        sourceLocationId = locRes.rows[0].id;
      }
    }

    // 5. Resolve items using CENTRALIZED pricing policy (single source of truth)
    let subtotalClp = 0;
    const preparedItems: Array<{
      productId: string;
      lotId: string;
      quantityUnits: number;
      weightKg: number;
      unitPriceClp: number;
      regularPriceSnapshotClp: number;
      promoApplied: boolean;
      grind: string;
      lineTotalClp: number;
      unitCostSnapshotClp: number;
    }> = [];

    for (const rawItem of input.items) {
      const qty = Math.floor(Number(rawItem.quantityUnits));
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new DomainError(
          "Cada ítem debe tener una cantidad entera positiva.",
          400,
          "INVALID_QUANTITY"
        );
      }

      const { productId, lotId, unitWeightGrams } =
        await resolveDefaultProductAndLot(rawItem.productId, rawItem.lotId, client);
      const pricing = await getActivePricing(productId, client);
      const unitCostSnapshotClp = await getLotEstimatedUnitCost(lotId, client);

      const { lineTotalClp, unitPriceClp, promoApplied } =
        resolveSaleLinePricing(qty, pricing, rawItem.tierCode);
      subtotalClp = roundMoney(subtotalClp + lineTotalClp);

      preparedItems.push({
        productId,
        lotId,
        quantityUnits: qty,
        weightKg: unitsToKg(qty, unitWeightGrams),
        unitPriceClp,
        regularPriceSnapshotClp: pricing.regularPriceClp,
        promoApplied,
        grind: rawItem.grind?.trim() || "Grano Entero",
        lineTotalClp,
        unitCostSnapshotClp,
      });
    }

    if (authorizedDiscountClp > subtotalClp) {
      throw new DomainError(
        "El descuento autorizado no puede superar el subtotal de la venta.",
        400,
        "DISCOUNT_EXCEEDS_SUBTOTAL"
      );
    }

    const shippingClp = roundMoney(Math.max(0, input.shippingClp ?? 0));
    const totalClp = roundMoney(subtotalClp - authorizedDiscountClp + shippingClp);
    const { net: netAmountClp, iva: ivaAmountClp } = splitGrossCLP(totalClp);

    const status: SaleStatus = input.status ?? "CONFIRMADO";
    if (status === "CANCELADO") {
      throw new DomainError(
        "No se puede crear una venta directamente en estado CANCELADO.",
        400,
        "INVALID_INITIAL_STATUS"
      );
    }

    const isRecognizedSale = RECOGNIZED_SALE_STATUSES.has(status);
    const inventoryState = isRecognizedSale ? "SOLD" : "RESERVED";
    const paymentStatus = status === "PAGADO" ? "PAGADO" : "PENDIENTE";
    const amountPaidClp = status === "PAGADO" ? totalClp : 0;
    const operationNumber = generateOperationNumber();
    const saleDate = input.saleDate
      ? new Date(input.saleDate).toISOString()
      : new Date().toISOString();

    const saleRes = await query<{ id: string }>(
      `INSERT INTO sales (
         operation_number, sale_type, channel_code, customer_id, customer_name_snapshot,
         partner_id, source_location_id, status, is_recognized_sale, inventory_state,
         subtotal_clp, authorized_discount_clp, discount_reason, shipping_clp,
         total_clp, net_amount_clp, iva_amount_clp,
         payment_method, payment_status, amount_paid_clp,
         sale_date, responsible_user_id, notes, idempotency_key, legacy_order_number
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15, $16, $17,
         $18, $19, $20,
         $21, $22, $23, $24, $25
       )
       RETURNING id`,
      [
        operationNumber,
        input.saleType,
        channelCode,
        customerId,
        customerName,
        partnerId,
        sourceLocationId,
        status,
        isRecognizedSale,
        inventoryState,
        subtotalClp,
        authorizedDiscountClp,
        input.discountReason?.trim() || null,
        shippingClp,
        totalClp,
        netAmountClp,
        ivaAmountClp,
        input.paymentMethod ?? "POR_DEFINIR",
        paymentStatus,
        amountPaidClp,
        saleDate,
        actor?.id ?? null,
        input.notes?.trim() || null,
        input.idempotencyKey ?? null,
        input.legacyOrderNumber ?? null,
      ],
      client
    );

    const saleId = saleRes.rows[0].id;

    // 6. Insert items & execute row-locked inventory movements atomically
    for (let idx = 0; idx < preparedItems.length; idx++) {
      const item = preparedItems[idx];
      await query(
        `INSERT INTO sale_items (
           sale_id, product_id, lot_id, quantity_units, weight_kg,
           unit_price_clp, regular_price_snapshot_clp, promo_applied,
           grind, line_total_clp, unit_cost_snapshot_clp
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          saleId,
          item.productId,
          item.lotId,
          item.quantityUnits,
          item.weightKg,
          item.unitPriceClp,
          item.regularPriceSnapshotClp,
          item.promoApplied,
          item.grind,
          item.lineTotalClp,
          item.unitCostSnapshotClp,
        ],
        client
      );

      await recordInventoryMovement(
        {
          productId: item.productId,
          lotId: item.lotId,
          movementType: isRecognizedSale ? "VENTA" : "RESERVA",
          quantityUnits: item.quantityUnits,
          fromLocationId: sourceLocationId,
          toLocationCode: isRecognizedSale ? "VENDIDO" : "RESERVADO",
          reason: isRecognizedSale
            ? `Venta ${operationNumber} (${channelCode})`
            : `Reserva pedido pendiente ${operationNumber}`,
          observations: input.notes ?? null,
          referenceType: "SALE",
          referenceId: saleId,
          idempotencyKey: `SALE_${isRecognizedSale ? "COMMIT" : "RESERVE"}_${saleId}_${idx}`,
        },
        actor,
        client
      );
    }

    // 7. If recognized B2B sale for a customer with commercial samples, link conversion & promote stage
    if (isRecognizedSale && customerId) {
      await query(
        `UPDATE commercial_samples
         SET converted_to_sale_id = $1, updated_at = NOW()
         WHERE customer_id = $2 AND converted_to_sale_id IS NULL`,
        [saleId, customerId],
        client
      );
      if (input.saleType === "B2B") {
        await query(
          `UPDATE customers
           SET pipeline_stage = 'CLIENTE_ACTIVO', updated_at = NOW()
           WHERE id = $1 AND pipeline_stage <> 'CLIENTE_ACTIVO'`,
          [customerId],
          client
        );
      }
    }

    await logAudit(
      {
        user: actor,
        action: "SALE_CREATE",
        entityType: "SALE",
        entityId: saleId,
        afterData: {
          operationNumber,
          saleType: input.saleType,
          channelCode,
          partnerId,
          status,
          isRecognizedSale,
          totalClp,
          itemsCount: preparedItems.length,
          totalUnits: totalRequestedUnits,
        },
      },
      client
    );

    return {
      id: saleId,
      operationNumber,
      saleType: input.saleType,
      channelCode,
      status,
      isRecognizedSale,
      subtotalClp,
      authorizedDiscountClp,
      shippingClp,
      totalClp,
      netAmountClp,
      ivaAmountClp,
      items: preparedItems,
      deduplicated: false,
    };
  });
}

/**
 * Transitions a sale/order status respecting inventory reservation, commit, and reversal rules.
 */
export async function transitionSaleStatus(
  saleId: string,
  input: {
    status: SaleStatus;
    paymentMethod?: PaymentMethod;
    amountPaidClp?: number;
    notes?: string;
  },
  actor: SessionUser
) {
  return withTransaction(async (client) => {
    const saleRes = await query<{
      id: string;
      operation_number: string;
      partner_id: string | null;
      customer_id: string | null;
      sale_type: "B2C" | "B2B";
      source_location_id: string;
      status: SaleStatus;
      is_recognized_sale: boolean;
      inventory_state: "NONE" | "RESERVED" | "SOLD" | "RELEASED";
      total_clp: string;
      payment_method: PaymentMethod;
      payment_status: string;
      amount_paid_clp: string;
    }>(
      `SELECT id, operation_number, partner_id, customer_id, sale_type,
              source_location_id, status, is_recognized_sale, inventory_state,
              total_clp, payment_method, payment_status, amount_paid_clp
       FROM sales
       WHERE id = $1
       FOR UPDATE`,
      [saleId],
      client
    );

    const sale = saleRes.rows[0];
    if (!sale) {
      throw new DomainError("Venta o pedido no encontrado.", 404, "SALE_NOT_FOUND");
    }

    // RBAC: SOCIO can only manage their own sales
    if (actor.role === "SOCIO" && sale.partner_id !== actor.partnerId) {
      throw new DomainError(
        "No tienes permisos para modificar ventas de otros usuarios o socios.",
        403,
        "FORBIDDEN"
      );
    }

    if (sale.status === "CANCELADO") {
      throw new DomainError(
        "Un pedido cancelado no puede reactivarse. Crea una nueva operación.",
        409,
        "SALE_ALREADY_CANCELLED"
      );
    }

    const itemsRes = await query<{
      id: string;
      product_id: string;
      lot_id: string;
      quantity_units: number;
    }>(
      "SELECT id, product_id, lot_id, quantity_units FROM sale_items WHERE sale_id = $1 ORDER BY id ASC",
      [saleId],
      client
    );

    const newStatus = input.status;
    let newInventoryState = sale.inventory_state;
    const newRecognized = RECOGNIZED_SALE_STATUSES.has(newStatus);

    // Handle inventory state transitions atomically
    if (sale.inventory_state === "RESERVED" && newRecognized) {
      // Convert RESERVADO -> VENDIDO
      for (let i = 0; i < itemsRes.rows.length; i++) {
        const item = itemsRes.rows[i];
        await recordInventoryMovement(
          {
            productId: item.product_id,
            lotId: item.lot_id,
            movementType: "VENTA",
            quantityUnits: item.quantity_units,
            fromLocationCode: "RESERVADO",
            toLocationCode: "VENDIDO",
            reason: `Confirmación de venta ${sale.operation_number} (${newStatus})`,
            referenceType: "SALE",
            referenceId: sale.id,
            idempotencyKey: `SALE_CONFIRM_${sale.id}_${i}`,
          },
          actor,
          client
        );
      }
      newInventoryState = "SOLD";
    } else if (sale.inventory_state === "RESERVED" && newStatus === "CANCELADO") {
      // Release reservation: RESERVADO -> source_location_id
      for (let i = 0; i < itemsRes.rows.length; i++) {
        const item = itemsRes.rows[i];
        await recordInventoryMovement(
          {
            productId: item.product_id,
            lotId: item.lot_id,
            movementType: "LIBERACION_RESERVA",
            quantityUnits: item.quantity_units,
            fromLocationCode: "RESERVADO",
            toLocationId: sale.source_location_id,
            reason: `Cancelación de pedido pendiente ${sale.operation_number}`,
            referenceType: "SALE",
            referenceId: sale.id,
            idempotencyKey: `SALE_RELEASE_${sale.id}_${i}`,
          },
          actor,
          client
        );
      }
      newInventoryState = "RELEASED";
    } else if (sale.inventory_state === "SOLD" && newStatus === "CANCELADO") {
      // Compensatory return movement: VENDIDO -> source_location_id
      for (let i = 0; i < itemsRes.rows.length; i++) {
        const item = itemsRes.rows[i];
        await recordInventoryMovement(
          {
            productId: item.product_id,
            lotId: item.lot_id,
            movementType: "DEVOLUCION",
            quantityUnits: item.quantity_units,
            fromLocationCode: "VENDIDO",
            toLocationId: sale.source_location_id,
            reason: `Anulación y devolución compensatoria venta ${sale.operation_number}`,
            observations: input.notes ?? null,
            referenceType: "SALE",
            referenceId: sale.id,
            idempotencyKey: `SALE_RETURN_${sale.id}_${i}`,
          },
          actor,
          client
        );
      }
      newInventoryState = "RELEASED";
    }

    const totalClp = roundMoney(sale.total_clp);
    let amountPaidClp =
      input.amountPaidClp !== undefined
        ? roundMoney(input.amountPaidClp)
        : roundMoney(sale.amount_paid_clp);
    let paymentStatus = sale.payment_status;

    if (newStatus === "CANCELADO") {
      paymentStatus = "ANULADO";
      amountPaidClp = 0;
    } else if (newStatus === "PAGADO" || amountPaidClp >= totalClp) {
      paymentStatus = "PAGADO";
      amountPaidClp = totalClp;
    } else if (amountPaidClp > 0) {
      paymentStatus = "PARCIAL";
    }

    await query(
      `UPDATE sales
       SET
         status = $1,
         is_recognized_sale = $2,
         inventory_state = $3,
         payment_method = COALESCE($4, payment_method),
         payment_status = $5,
         amount_paid_clp = $6,
         notes = CASE WHEN $7::text IS NOT NULL THEN COALESCE(notes || ' | ', '') || $7::text ELSE notes END,
         updated_at = NOW()
       WHERE id = $8`,
      [
        newStatus,
        newRecognized,
        newInventoryState,
        input.paymentMethod ?? null,
        paymentStatus,
        amountPaidClp,
        input.notes?.trim() || null,
        saleId,
      ],
      client
    );

    if (newRecognized && sale.customer_id) {
      await query(
        `UPDATE commercial_samples
         SET converted_to_sale_id = $1, updated_at = NOW()
         WHERE customer_id = $2 AND converted_to_sale_id IS NULL`,
        [saleId, sale.customer_id],
        client
      );
      if (sale.sale_type === "B2B") {
        await query(
          `UPDATE customers
           SET pipeline_stage = 'CLIENTE_ACTIVO', updated_at = NOW()
           WHERE id = $1`,
          [sale.customer_id],
          client
        );
      }
    }

    await logAudit(
      {
        user: actor,
        action: "SALE_STATUS_CHANGE",
        entityType: "SALE",
        entityId: saleId,
        beforeData: {
          status: sale.status,
          inventoryState: sale.inventory_state,
          paymentStatus: sale.payment_status,
        },
        afterData: {
          status: newStatus,
          inventoryState: newInventoryState,
          paymentStatus,
          amountPaidClp,
        },
      },
      client
    );

    return {
      id: sale.id,
      operationNumber: sale.operation_number,
      status: newStatus,
      isRecognizedSale: newRecognized,
      inventoryState: newInventoryState,
      paymentStatus,
      amountPaidClp,
    };
  });
}

/**
 * Lists sales & orders filtered by RBAC, channel, status, type, and date range.
 */
export async function listSales(
  actor: SessionUser,
  filters?: {
    status?: string;
    channelCode?: string;
    saleType?: string;
    partnerId?: string;
    fromDate?: string;
    toDate?: string;
    limit?: number;
  }
) {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (actor.role === "SOCIO") {
    params.push(actor.partnerId || "00000000-0000-0000-0000-000000000000");
    conditions.push(`s.partner_id = $${params.length}::uuid`);
  } else if (filters?.partnerId) {
    params.push(filters.partnerId);
    conditions.push(`s.partner_id = $${params.length}::uuid`);
  }

  if (filters?.status) {
    params.push(filters.status);
    conditions.push(`s.status = $${params.length}`);
  }
  if (filters?.channelCode) {
    params.push(filters.channelCode);
    conditions.push(`s.channel_code = $${params.length}`);
  }
  if (filters?.saleType) {
    params.push(filters.saleType);
    conditions.push(`s.sale_type = $${params.length}`);
  }
  if (filters?.fromDate) {
    params.push(filters.fromDate);
    conditions.push(`s.sale_date >= $${params.length}::timestamptz`);
  }
  if (filters?.toDate) {
    params.push(filters.toDate);
    conditions.push(`s.sale_date <= $${params.length}::timestamptz`);
  }

  const limit = Math.min(500, Math.max(1, filters?.limit ?? 150));
  params.push(limit);

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const res = await query<{
    id: string;
    operation_number: string;
    legacy_order_number: string | null;
    sale_type: "B2C" | "B2B";
    channel_code: string;
    channel_name: string;
    customer_id: string | null;
    customer_name_snapshot: string;
    partner_id: string | null;
    partner_name: string | null;
    source_location_code: string;
    status: SaleStatus;
    is_recognized_sale: boolean;
    subtotal_clp: string;
    authorized_discount_clp: string;
    shipping_clp: string;
    total_clp: string;
    net_amount_clp: string;
    iva_amount_clp: string;
    payment_method: PaymentMethod;
    payment_status: string;
    amount_paid_clp: string;
    sale_date: Date;
    responsible_user_name: string | null;
    notes: string | null;
    total_units: string;
    total_weight_kg: string;
    unit_price_clp: string;
  }>(
    `SELECT
       s.id,
       s.operation_number,
       s.legacy_order_number,
       s.sale_type,
       s.channel_code,
       sc.name AS channel_name,
       s.customer_id,
       s.customer_name_snapshot,
       s.partner_id,
       p.name AS partner_name,
       il.code AS source_location_code,
       s.status,
       s.is_recognized_sale,
       s.subtotal_clp,
       s.authorized_discount_clp,
       s.shipping_clp,
       s.total_clp,
       s.net_amount_clp,
       s.iva_amount_clp,
       s.payment_method,
       s.payment_status,
       s.amount_paid_clp,
       s.sale_date,
       u.name AS responsible_user_name,
       s.notes,
       COALESCE(SUM(si.quantity_units), 0) AS total_units,
       COALESCE(SUM(si.weight_kg), 0) AS total_weight_kg,
       COALESCE(MAX(si.unit_price_clp), 0) AS unit_price_clp
     FROM sales s
     INNER JOIN sales_channels sc ON sc.code = s.channel_code
     INNER JOIN inventory_locations il ON il.id = s.source_location_id
     LEFT JOIN partners p ON p.id = s.partner_id
     LEFT JOIN users u ON u.id = s.responsible_user_id
     LEFT JOIN sale_items si ON si.sale_id = s.id
     ${whereClause}
     GROUP BY s.id, sc.name, p.name, il.code, u.name
     ORDER BY s.sale_date DESC, s.created_at DESC
     LIMIT $${params.length}`,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    operationNumber: r.operation_number,
    legacyOrderNumber: r.legacy_order_number,
    saleType: r.sale_type,
    channelCode: r.channel_code,
    channelName: r.channel_name,
    customerId: r.customer_id,
    customerName: r.customer_name_snapshot,
    partnerId: r.partner_id,
    partnerName: r.partner_name,
    sourceLocationCode: r.source_location_code,
    status: r.status,
    isRecognizedSale: r.is_recognized_sale,
    subtotalClp: roundMoney(r.subtotal_clp),
    authorizedDiscountClp: roundMoney(r.authorized_discount_clp),
    shippingClp: roundMoney(r.shipping_clp),
    totalClp: roundMoney(r.total_clp),
    netAmountClp: roundMoney(r.net_amount_clp),
    ivaAmountClp: roundMoney(r.iva_amount_clp),
    paymentMethod: r.payment_method,
    paymentStatus: r.payment_status,
    amountPaidClp: roundMoney(r.amount_paid_clp),
    saleDate: r.sale_date.toISOString(),
    responsibleUserName: r.responsible_user_name,
    notes: r.notes,
    totalUnits: Number(r.total_units),
    totalWeightKg: Number(r.total_weight_kg),
    unitPriceClp: roundMoney(r.unit_price_clp),
  }));
}

/**
 * Helper to list active configurable sales channels and add new channels (ADMIN).
 */
export async function listSalesChannels() {
  const res = await query<{
    id: string;
    code: string;
    name: string;
    description: string | null;
    is_active: boolean;
  }>("SELECT id, code, name, description, is_active FROM sales_channels ORDER BY name ASC");
  return res.rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    isActive: r.is_active,
  }));
}

export async function createSalesChannel(
  input: { code: string; name: string; description?: string },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede crear nuevos canales de venta.",
      403,
      "FORBIDDEN"
    );
  }
  const normalizedCode = input.code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, "_");
  const res = await query<{ id: string; code: string; name: string }>(
    `INSERT INTO sales_channels (code, name, description)
     VALUES ($1, $2, $3)
     RETURNING id, code, name`,
    [normalizedCode, input.name.trim(), input.description?.trim() || null]
  );
  return res.rows[0];
}

export { PRIMARY_PRODUCT_SKU };
