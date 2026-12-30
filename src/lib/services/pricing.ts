import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { logAudit, type SessionUser } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { roundCLP, roundMoney } from "@/lib/money";

export const PRIMARY_PRODUCT_SKU = "SAR-MARS-250G";
export const DEFAULT_PACK_1KG_PRICE_CLP = 49990;
export const DEFAULT_PACK_3KG_PRICE_CLP = 129990;

export type PricingTierCode = "UNIT_250G" | "PACK_1KG" | "PACK_3KG";

export interface ActivePricingDTO {
  productId: string;
  sku: string;
  productName: string;
  unitWeightGrams: number;
  regularPriceClp: number;
  promoPriceClp: number | null;
  promoActive: boolean;
  promoStartsAt: string | null;
  promoEndsAt: string | null;
  isPromoEffective: boolean;
  effectivePriceClp: number;
  savingsClp: number;
  discountPercent: number;
  /** Optional centralized closed prices for volume packs (4x250g = 1kg, 12x250g = 3kg) */
  pack1kgPriceClp: number | null;
  pack3kgPriceClp: number | null;
  pack1kgRegularPriceClp: number;
  pack3kgRegularPriceClp: number;
  pack1kgEffectivePriceClp: number;
  pack3kgEffectivePriceClp: number;
  pack1kgDiscountPercent: number;
  pack3kgDiscountPercent: number;
  currency: string;
  includesIva: boolean;
  updatedAt: string;
}

export interface PricingHistoryItem {
  id: number;
  previousRegularPriceClp: number | null;
  newRegularPriceClp: number;
  previousPromoPriceClp: number | null;
  newPromoPriceClp: number | null;
  previousPromoActive: boolean | null;
  newPromoActive: boolean;
  previousPack1kgPriceClp: number | null;
  newPack1kgPriceClp: number | null;
  previousPack3kgPriceClp: number | null;
  newPack3kgPriceClp: number | null;
  promoStartsAt: string | null;
  promoEndsAt: string | null;
  reason: string | null;
  changedByName: string | null;
  changedByEmail: string | null;
  changedAt: string;
}

export function evaluatePromoEffective(
  promoActive: boolean,
  promoPriceClp: number | null,
  regularPriceClp: number,
  promoStartsAt: Date | string | null,
  promoEndsAt: Date | string | null,
  now: Date = new Date()
): boolean {
  if (!promoActive || promoPriceClp === null || promoPriceClp <= 0) {
    return false;
  }
  if (promoPriceClp >= regularPriceClp) {
    return false;
  }
  if (promoStartsAt) {
    const start = new Date(promoStartsAt);
    if (now < start) return false;
  }
  if (promoEndsAt) {
    const end = new Date(promoEndsAt);
    if (now > end) return false;
  }
  return true;
}

/**
 * Resolves the exact centralized line total and effective unit price for a sale item
 * according to the official tier (single 250g bag, Pack 1kg = 4 bags, Caja 3kg = 12 bags).
 */
export function resolveSaleLinePricing(
  quantityUnits: number,
  pricing: ActivePricingDTO,
  tierCode?: PricingTierCode
): {
  lineTotalClp: number;
  unitPriceClp: number;
  promoApplied: boolean;
} {
  if (tierCode === "PACK_1KG") {
    if (quantityUnits % 4 !== 0) {
      throw new DomainError(
        "La tarifa Pack 1 Kilo requiere múltiplos de 4 bolsas de 250g.",
        400,
        "INVALID_TIER_QUANTITY"
      );
    }
    const packs = quantityUnits / 4;
    const lineTotalClp = roundMoney(pricing.pack1kgEffectivePriceClp * packs);
    const unitPriceClp = roundMoney(lineTotalClp / quantityUnits);
    return {
      lineTotalClp,
      unitPriceClp,
      promoApplied: lineTotalClp < roundMoney(pricing.regularPriceClp * quantityUnits),
    };
  }

  if (tierCode === "PACK_3KG") {
    if (quantityUnits % 12 !== 0) {
      throw new DomainError(
        "La tarifa Caja 3 Kilos requiere múltiplos de 12 bolsas de 250g.",
        400,
        "INVALID_TIER_QUANTITY"
      );
    }
    const packs = quantityUnits / 12;
    const lineTotalClp = roundMoney(pricing.pack3kgEffectivePriceClp * packs);
    const unitPriceClp = roundMoney(lineTotalClp / quantityUnits);
    return {
      lineTotalClp,
      unitPriceClp,
      promoApplied: lineTotalClp < roundMoney(pricing.regularPriceClp * quantityUnits),
    };
  }

  const lineTotalClp = roundMoney(pricing.effectivePriceClp * quantityUnits);
  return {
    lineTotalClp,
    unitPriceClp: pricing.effectivePriceClp,
    promoApplied: pricing.isPromoEffective,
  };
}

/**
 * Fetches the centralized single-price + volume-tier policy for a product (defaults to Marsellesa 250g).
 */
export async function getActivePricing(
  skuOrProductId: string = PRIMARY_PRODUCT_SKU,
  client?: PoolClient
): Promise<ActivePricingDTO> {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      skuOrProductId
    );

  const res = await query<{
    product_id: string;
    sku: string;
    product_name: string;
    unit_weight_grams: number;
    regular_price_clp: string;
    promo_price_clp: string | null;
    promo_active: boolean;
    promo_starts_at: Date | null;
    promo_ends_at: Date | null;
    pack_1kg_price_clp: string | null;
    pack_3kg_price_clp: string | null;
    currency: string;
    includes_iva: boolean;
    updated_at: Date;
  }>(
    `SELECT
       p.id AS product_id,
       p.sku,
       p.name AS product_name,
       p.unit_weight_grams,
       pp.regular_price_clp,
       pp.promo_price_clp,
       pp.promo_active,
       pp.promo_starts_at,
       pp.promo_ends_at,
       pp.pack_1kg_price_clp,
       pp.pack_3kg_price_clp,
       pp.currency,
       pp.includes_iva,
       pp.updated_at
     FROM products p
     INNER JOIN pricing_policies pp ON pp.product_id = p.id
     WHERE ${isUuid ? "p.id = $1" : "p.sku = $1"}
     LIMIT 1`,
    [skuOrProductId],
    client
  );

  const row = res.rows[0];
  if (!row) {
    throw new DomainError(
      "No se encontró política de precios activa para el producto.",
      404,
      "PRICING_NOT_FOUND"
    );
  }

  const regularPriceClp = roundCLP(row.regular_price_clp);
  const promoPriceClp =
    row.promo_price_clp !== null ? roundCLP(row.promo_price_clp) : null;
  const isPromoEffective = evaluatePromoEffective(
    row.promo_active,
    promoPriceClp,
    regularPriceClp,
    row.promo_starts_at,
    row.promo_ends_at
  );
  const effectivePriceClp =
    isPromoEffective && promoPriceClp !== null
      ? promoPriceClp
      : regularPriceClp;
  const savingsClp = Math.max(0, regularPriceClp - effectivePriceClp);
  const discountPercent =
    regularPriceClp > 0
      ? Math.round((savingsClp / regularPriceClp) * 100)
      : 0;

  const pack1kgPriceClp =
    row.pack_1kg_price_clp !== null ? roundCLP(row.pack_1kg_price_clp) : null;
  const pack3kgPriceClp =
    row.pack_3kg_price_clp !== null ? roundCLP(row.pack_3kg_price_clp) : null;

  const pack1kgRegularPriceClp = regularPriceClp * 4;
  const pack3kgRegularPriceClp = regularPriceClp * 12;
  const pack1kgEffectivePriceClp =
    pack1kgPriceClp !== null ? pack1kgPriceClp : effectivePriceClp * 4;
  const pack3kgEffectivePriceClp =
    pack3kgPriceClp !== null ? pack3kgPriceClp : effectivePriceClp * 12;

  const pack1kgDiscountPercent =
    pack1kgRegularPriceClp > 0 && pack1kgEffectivePriceClp < pack1kgRegularPriceClp
      ? Math.round(
          ((pack1kgRegularPriceClp - pack1kgEffectivePriceClp) /
            pack1kgRegularPriceClp) *
            100
        )
      : 0;
  const pack3kgDiscountPercent =
    pack3kgRegularPriceClp > 0 && pack3kgEffectivePriceClp < pack3kgRegularPriceClp
      ? Math.round(
          ((pack3kgRegularPriceClp - pack3kgEffectivePriceClp) /
            pack3kgRegularPriceClp) *
            100
        )
      : 0;

  return {
    productId: row.product_id,
    sku: row.sku,
    productName: row.product_name,
    unitWeightGrams: row.unit_weight_grams,
    regularPriceClp,
    promoPriceClp,
    promoActive: row.promo_active,
    promoStartsAt: row.promo_starts_at ? row.promo_starts_at.toISOString() : null,
    promoEndsAt: row.promo_ends_at ? row.promo_ends_at.toISOString() : null,
    isPromoEffective,
    effectivePriceClp,
    savingsClp,
    discountPercent,
    pack1kgPriceClp,
    pack3kgPriceClp,
    pack1kgRegularPriceClp,
    pack3kgRegularPriceClp,
    pack1kgEffectivePriceClp,
    pack3kgEffectivePriceClp,
    pack1kgDiscountPercent,
    pack3kgDiscountPercent,
    currency: row.currency,
    includesIva: row.includes_iva,
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * Lists complete immutable pricing modification history for a product.
 */
export async function getPricingHistory(
  productId?: string,
  limit: number = 50
): Promise<PricingHistoryItem[]> {
  const res = await query<{
    id: string;
    previous_regular_price_clp: string | null;
    new_regular_price_clp: string;
    previous_promo_price_clp: string | null;
    new_promo_price_clp: string | null;
    previous_promo_active: boolean | null;
    new_promo_active: boolean;
    previous_pack_1kg_price_clp: string | null;
    new_pack_1kg_price_clp: string | null;
    previous_pack_3kg_price_clp: string | null;
    new_pack_3kg_price_clp: string | null;
    promo_starts_at: Date | null;
    promo_ends_at: Date | null;
    reason: string | null;
    changed_by_name: string | null;
    changed_by_email: string | null;
    changed_at: Date;
  }>(
    `SELECT
       ph.id,
       ph.previous_regular_price_clp,
       ph.new_regular_price_clp,
       ph.previous_promo_price_clp,
       ph.new_promo_price_clp,
       ph.previous_promo_active,
       ph.new_promo_active,
       ph.previous_pack_1kg_price_clp,
       ph.new_pack_1kg_price_clp,
       ph.previous_pack_3kg_price_clp,
       ph.new_pack_3kg_price_clp,
       ph.promo_starts_at,
       ph.promo_ends_at,
       ph.reason,
       u.name AS changed_by_name,
       u.email AS changed_by_email,
       ph.changed_at
     FROM pricing_history ph
     INNER JOIN products p ON p.id = ph.product_id
     LEFT JOIN users u ON u.id = ph.changed_by
     WHERE ($1::uuid IS NULL AND p.sku = $2) OR ph.product_id = $1::uuid
     ORDER BY ph.changed_at DESC, ph.id DESC
     LIMIT $3`,
    [productId ?? null, PRIMARY_PRODUCT_SKU, limit]
  );

  return res.rows.map((r) => ({
    id: Number(r.id),
    previousRegularPriceClp:
      r.previous_regular_price_clp !== null
        ? roundCLP(r.previous_regular_price_clp)
        : null,
    newRegularPriceClp: roundCLP(r.new_regular_price_clp),
    previousPromoPriceClp:
      r.previous_promo_price_clp !== null
        ? roundCLP(r.previous_promo_price_clp)
        : null,
    newPromoPriceClp:
      r.new_promo_price_clp !== null ? roundCLP(r.new_promo_price_clp) : null,
    previousPromoActive: r.previous_promo_active,
    newPromoActive: r.new_promo_active,
    previousPack1kgPriceClp:
      r.previous_pack_1kg_price_clp !== null
        ? roundCLP(r.previous_pack_1kg_price_clp)
        : null,
    newPack1kgPriceClp:
      r.new_pack_1kg_price_clp !== null
        ? roundCLP(r.new_pack_1kg_price_clp)
        : null,
    previousPack3kgPriceClp:
      r.previous_pack_3kg_price_clp !== null
        ? roundCLP(r.previous_pack_3kg_price_clp)
        : null,
    newPack3kgPriceClp:
      r.new_pack_3kg_price_clp !== null
        ? roundCLP(r.new_pack_3kg_price_clp)
        : null,
    promoStartsAt: r.promo_starts_at ? r.promo_starts_at.toISOString() : null,
    promoEndsAt: r.promo_ends_at ? r.promo_ends_at.toISOString() : null,
    reason: r.reason,
    changedByName: r.changed_by_name,
    changedByEmail: r.changed_by_email,
    changedAt: r.changed_at.toISOString(),
  }));
}

export interface UpdatePricingInput {
  productId?: string;
  regularPriceClp: number;
  promoPriceClp: number | null;
  promoActive: boolean;
  pack1kgPriceClp?: number | null;
  pack3kgPriceClp?: number | null;
  promoStartsAt?: string | null;
  promoEndsAt?: string | null;
  reason?: string;
}

/**
 * Updates centralized pricing policy (ADMIN only), validates rules,
 * appends pricing_history, and logs audit entry atomically.
 * Historical sales remain completely untouched because sale_items store price snapshots.
 */
export async function updatePricingPolicy(
  input: UpdatePricingInput,
  actor: SessionUser,
  ipAddress?: string | null
): Promise<ActivePricingDTO> {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede modificar la política de precios.",
      403,
      "FORBIDDEN"
    );
  }

  const regularPriceClp = roundCLP(input.regularPriceClp);
  const promoPriceClp =
    input.promoPriceClp !== null && input.promoPriceClp !== undefined
      ? roundCLP(input.promoPriceClp)
      : null;

  if (!Number.isFinite(regularPriceClp) || regularPriceClp <= 0) {
    throw new DomainError(
      "El precio regular debe ser mayor a $0 CLP.",
      400,
      "INVALID_REGULAR_PRICE"
    );
  }

  if (promoPriceClp !== null) {
    if (!Number.isFinite(promoPriceClp) || promoPriceClp <= 0) {
      throw new DomainError(
        "El precio promocional debe ser mayor a $0 CLP.",
        400,
        "INVALID_PROMO_PRICE"
      );
    }
    if (promoPriceClp > regularPriceClp) {
      throw new DomainError(
        "El precio promocional no puede ser mayor que el precio regular.",
        400,
        "PROMO_EXCEEDS_REGULAR"
      );
    }
  }

  if (input.promoActive && promoPriceClp === null) {
    throw new DomainError(
      "Debe indicar un precio promocional para activar la promoción.",
      400,
      "PROMO_PRICE_REQUIRED"
    );
  }

  const startsAt = input.promoStartsAt ? new Date(input.promoStartsAt) : null;
  const endsAt = input.promoEndsAt ? new Date(input.promoEndsAt) : null;

  if (startsAt && Number.isNaN(startsAt.getTime())) {
    throw new DomainError("Fecha de inicio de promoción inválida.", 400, "INVALID_DATE");
  }
  if (endsAt && Number.isNaN(endsAt.getTime())) {
    throw new DomainError("Fecha de término de promoción inválida.", 400, "INVALID_DATE");
  }
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new DomainError(
      "La fecha de término de la promoción debe ser posterior a la fecha de inicio.",
      400,
      "INVALID_PROMO_WINDOW"
    );
  }

  return withTransaction(async (client) => {
    const current = await getActivePricing(
      input.productId || PRIMARY_PRODUCT_SKU,
      client
    );

    const nextPack1kg =
      input.pack1kgPriceClp === undefined
        ? current.pack1kgPriceClp
        : input.pack1kgPriceClp === null
          ? null
          : roundCLP(input.pack1kgPriceClp);

    const nextPack3kg =
      input.pack3kgPriceClp === undefined
        ? current.pack3kgPriceClp
        : input.pack3kgPriceClp === null
          ? null
          : roundCLP(input.pack3kgPriceClp);

    if (nextPack1kg !== null) {
      if (!Number.isFinite(nextPack1kg) || nextPack1kg <= 0) {
        throw new DomainError(
          "El precio del Pack 1 Kilo debe ser mayor a $0 CLP.",
          400,
          "INVALID_TIER_PRICE"
        );
      }
      if (nextPack1kg > regularPriceClp * 4) {
        throw new DomainError(
          "El precio del Pack 1 Kilo no puede superar el valor regular de 4 bolsas.",
          400,
          "TIER_EXCEEDS_REGULAR"
        );
      }
    }

    if (nextPack3kg !== null) {
      if (!Number.isFinite(nextPack3kg) || nextPack3kg <= 0) {
        throw new DomainError(
          "El precio de la Caja 3 Kilos debe ser mayor a $0 CLP.",
          400,
          "INVALID_TIER_PRICE"
        );
      }
      if (nextPack3kg > regularPriceClp * 12) {
        throw new DomainError(
          "El precio de la Caja 3 Kilos no puede superar el valor regular de 12 bolsas.",
          400,
          "TIER_EXCEEDS_REGULAR"
        );
      }
    }

    await query(
      `UPDATE pricing_policies
       SET
         regular_price_clp = $1,
         promo_price_clp = $2,
         promo_active = $3,
         pack_1kg_price_clp = $4,
         pack_3kg_price_clp = $5,
         promo_starts_at = $6,
         promo_ends_at = $7,
         updated_by = $8,
         updated_at = NOW()
       WHERE product_id = $9`,
      [
        regularPriceClp,
        promoPriceClp,
        input.promoActive,
        nextPack1kg,
        nextPack3kg,
        startsAt ? startsAt.toISOString() : null,
        endsAt ? endsAt.toISOString() : null,
        actor.id,
        current.productId,
      ],
      client
    );

    await query(
      `INSERT INTO pricing_history (
         product_id,
         previous_regular_price_clp,
         new_regular_price_clp,
         previous_promo_price_clp,
         new_promo_price_clp,
         previous_promo_active,
         new_promo_active,
         previous_pack_1kg_price_clp,
         new_pack_1kg_price_clp,
         previous_pack_3kg_price_clp,
         new_pack_3kg_price_clp,
         promo_starts_at,
         promo_ends_at,
         reason,
         changed_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        current.productId,
        current.regularPriceClp,
        regularPriceClp,
        current.promoPriceClp,
        promoPriceClp,
        current.promoActive,
        input.promoActive,
        current.pack1kgPriceClp,
        nextPack1kg,
        current.pack3kgPriceClp,
        nextPack3kg,
        startsAt ? startsAt.toISOString() : null,
        endsAt ? endsAt.toISOString() : null,
        input.reason?.trim() || "Actualización de política comercial",
        actor.id,
      ],
      client
    );

    const updated = await getActivePricing(current.productId, client);

    await logAudit(
      {
        user: actor,
        action: "PRICE_UPDATE",
        entityType: "PRICING_POLICY",
        entityId: current.productId,
        beforeData: {
          regularPriceClp: current.regularPriceClp,
          promoPriceClp: current.promoPriceClp,
          promoActive: current.promoActive,
          effectivePriceClp: current.effectivePriceClp,
          pack1kgPriceClp: current.pack1kgPriceClp,
          pack3kgPriceClp: current.pack3kgPriceClp,
        },
        afterData: {
          regularPriceClp: updated.regularPriceClp,
          promoPriceClp: updated.promoPriceClp,
          promoActive: updated.promoActive,
          effectivePriceClp: updated.effectivePriceClp,
          pack1kgPriceClp: updated.pack1kgPriceClp,
          pack3kgPriceClp: updated.pack3kgPriceClp,
        },
        metadata: { reason: input.reason ?? null },
        ipAddress: ipAddress ?? null,
      },
      client
    );

    return updated;
  });
}
