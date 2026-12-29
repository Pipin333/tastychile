/**
 * Precision numeric helpers for Chilean Pesos (CLP) and coffee weight (kg / grams).
 * Uses integer scaling to prevent IEEE-754 floating-point drift in financial and stock calculations.
 */

export const IVA_RATE_CHILE = 0.19;
export const STANDARD_BAG_WEIGHT_GRAMS = 250;

/**
 * Rounds a monetary amount to 2 decimal places using integer centavo scaling.
 */
export function roundMoney(value: number | string): number {
  const num = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Rounds a CLP consumer price to the nearest integer peso (CLP has no circulating decimals).
 */
export function roundCLP(value: number | string): number {
  const num = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num);
}

/**
 * Converts a number of bags to exact kilograms (3 decimal places, e.g., 1 bag of 250g = 0.250 kg).
 */
export function unitsToKg(
  units: number,
  unitWeightGrams: number = STANDARD_BAG_WEIGHT_GRAMS
): number {
  const totalGrams = Math.round(units) * Math.round(unitWeightGrams);
  return totalGrams / 1000;
}

/**
 * Converts kilograms to whole bags when exact, returning null if not an exact multiple.
 */
export function kgToExactUnits(
  kg: number,
  unitWeightGrams: number = STANDARD_BAG_WEIGHT_GRAMS
): number | null {
  const grams = Math.round(kg * 1000);
  if (grams <= 0 || grams % unitWeightGrams !== 0) {
    return null;
  }
  return grams / unitWeightGrams;
}

/**
 * Splits a gross CLP amount (IVA included at 19%) into Net and IVA with exact conservation:
 * net + iva === gross.
 */
export function splitGrossCLP(grossClp: number): {
  gross: number;
  net: number;
  iva: number;
} {
  const gross = roundMoney(grossClp);
  const net = roundMoney(gross / (1 + IVA_RATE_CHILE));
  const iva = roundMoney(gross - net);
  return { gross, net, iva };
}

/**
 * Computes Gross and IVA from a Net CLP amount with exact conservation.
 */
export function fromNetCLP(
  netClp: number,
  applyIva: boolean = true
): {
  net: number;
  iva: number;
  gross: number;
} {
  const net = roundMoney(netClp);
  const iva = applyIva ? roundMoney(net * IVA_RATE_CHILE) : 0;
  const gross = roundMoney(net + iva);
  return { net, iva, gross };
}

/**
 * Formats CLP currency for Chilean locale (e.g., "$13.990").
 */
export function formatCLP(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "$0";
  return `$${Math.round(num).toLocaleString("es-CL")}`;
}

/**
 * Formats kilograms cleanly in Spanish Chilean format (e.g., "2,75 kg" or "200 kg").
 */
export function formatKg(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "0 kg";
  const formatted = num.toLocaleString("es-CL", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
  return `${formatted} kg`;
}
