import { isDatabaseConfigured, query } from "@/lib/db";
import { getActivePricing, PRIMARY_PRODUCT_SKU } from "./pricing";

export interface PublicProductOffering {
  sku: string;
  name: string;
  originCountry: string;
  originRegion: string;
  variety: string;
  altitudeMasl: number;
  scaScore: number;
  presentation: string;
  unitWeightGrams: number;
  imageUrl: string;
  regularPriceClp: number;
  promoPriceClp: number | null;
  isPromoEffective: boolean;
  effectivePriceClp: number;
  savingsClp: number;
  discountPercent: number;
  includesIva: boolean;
  /**
   * Public availability calculated from real sellable warehouse stock,
   * WITHOUT exposing internal stock counts, partner inventory, or financial data.
   */
  availabilityStatus: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";
  availabilityLabel: string;
  isAvailable: boolean;
}

const FALLBACK_PUBLIC_OFFERING: PublicProductOffering = {
  sku: PRIMARY_PRODUCT_SKU,
  name: "Café de Especialidad Marsellesa de Altura (250g)",
  originCountry: "Perú",
  originRegion: "Tingo María, Huánuco",
  variety: "Marsellesa",
  altitudeMasl: 1820,
  scaScore: 87.0,
  presentation: "Café tostado en grano · Bolsa sellada 250g",
  unitWeightGrams: 250,
  imageUrl: "/images/origen/bolsa-y-extraccion.png",
  regularPriceClp: 17990,
  promoPriceClp: 13990,
  isPromoEffective: true,
  effectivePriceClp: 13990,
  savingsClp: 4000,
  discountPercent: 22,
  includesIva: true,
  availabilityStatus: "IN_STOCK",
  availabilityLabel: "Disponible para despacho inmediato",
  isAvailable: true,
};

/**
 * Fetches live public offering (product details + centralized pricing + real availability state).
 * Strictly strips all internal inventory counts, partner stock, and financial metrics.
 */
export async function getPublicProductOffering(): Promise<PublicProductOffering> {
  if (!isDatabaseConfigured()) {
    return FALLBACK_PUBLIC_OFFERING;
  }

  try {
    const pricing = await getActivePricing(PRIMARY_PRODUCT_SKU);
    const prodRes = await query<{
      origin_country: string;
      origin_region: string;
      variety: string;
      altitude_masl: number;
      sca_score: string;
      presentation: string;
      image_url: string | null;
    }>(
      `SELECT origin_country, origin_region, variety, altitude_masl, sca_score, presentation, image_url
       FROM products
       WHERE id = $1
       LIMIT 1`,
      [pricing.productId]
    );

    const availRes = await query<{ sellable_units: string }>(
      `SELECT COALESCE(SUM(ib.units), 0) AS sellable_units
       FROM inventory_balances ib
       INNER JOIN inventory_locations il ON il.id = ib.location_id
       WHERE ib.product_id = $1
         AND il.location_type = 'WAREHOUSE'
         AND il.is_active = TRUE`,
      [pricing.productId]
    );

    const sellableUnits = Number(availRes.rows[0]?.sellable_units ?? 0);
    let availabilityStatus: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK" = "IN_STOCK";
    let availabilityLabel = "Disponible para despacho inmediato";
    if (sellableUnits <= 0) {
      availabilityStatus = "OUT_OF_STOCK";
      availabilityLabel = "Sin stock temporalmente";
    } else if (sellableUnits <= 20) {
      availabilityStatus = "LOW_STOCK";
      availabilityLabel = "Últimas unidades disponibles del lote";
    }

    const p = prodRes.rows[0];
    return {
      sku: pricing.sku,
      name: pricing.productName,
      originCountry: p?.origin_country || "Perú",
      originRegion: p?.origin_region || "Tingo María, Huánuco",
      variety: p?.variety || "Marsellesa",
      altitudeMasl: p?.altitude_masl ?? 1820,
      scaScore: Number(p?.sca_score ?? 87.0),
      presentation: p?.presentation || "Café tostado en grano · Bolsa sellada 250g",
      unitWeightGrams: pricing.unitWeightGrams,
      imageUrl: p?.image_url || "/images/origen/bolsa-y-extraccion.png",
      regularPriceClp: pricing.regularPriceClp,
      promoPriceClp: pricing.promoPriceClp,
      isPromoEffective: pricing.isPromoEffective,
      effectivePriceClp: pricing.effectivePriceClp,
      savingsClp: pricing.savingsClp,
      discountPercent: pricing.discountPercent,
      includesIva: pricing.includesIva,
      availabilityStatus,
      availabilityLabel,
      isAvailable: sellableUnits > 0,
    };
  } catch (err) {
    console.warn("[PublicCatalog] Fallback por error consultando DB:", err);
    return FALLBACK_PUBLIC_OFFERING;
  }
}
