import { query } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { roundMoney } from "@/lib/money";
import { getInventorySummary } from "./inventory";
import { getActivePricing } from "./pricing";
import { getPartnerDetail } from "./partners";

export type DashboardPeriod = "day" | "week" | "month" | "custom" | "all";

export function resolveDateRange(
  period: DashboardPeriod,
  from?: string | null,
  to?: string | null
): { fromDate: string | null; toDate: string | null } {
  const now = new Date();
  if (period === "custom") {
    return {
      fromDate: from ? new Date(from).toISOString() : null,
      toDate: to ? new Date(to).toISOString() : null,
    };
  }
  if (period === "day") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { fromDate: start.toISOString(), toDate: now.toISOString() };
  }
  if (period === "week") {
    const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return { fromDate: start.toISOString(), toDate: now.toISOString() };
  }
  if (period === "month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { fromDate: start.toISOString(), toDate: now.toISOString() };
  }
  return { fromDate: null, toDate: null };
}

/**
 * Returns complete dashboard KPIs and chart datasets.
 * Enforces RBAC: SOCIO users receive strictly their own partner view (zero global financial leakage).
 */
export async function getDashboardMetrics(
  actor: SessionUser,
  options?: { period?: DashboardPeriod; from?: string | null; to?: string | null }
) {
  const pricing = await getActivePricing();

  if (actor.role === "SOCIO") {
    if (!actor.partnerId) {
      return {
        scope: "PARTNER" as const,
        pricing,
        partnerDetail: null,
      };
    }
    const partnerDetail = await getPartnerDetail(actor.partnerId, actor);
    return {
      scope: "PARTNER" as const,
      pricing,
      partnerDetail,
    };
  }

  const period: DashboardPeriod = options?.period || "all";
  const { fromDate, toDate } = resolveDateRange(period, options?.from, options?.to);

  const dateClauses: string[] = [];
  const params: unknown[] = [];
  if (fromDate) {
    params.push(fromDate);
    dateClauses.push(`s.sale_date >= $${params.length}::timestamptz`);
  }
  if (toDate) {
    params.push(toDate);
    dateClauses.push(`s.sale_date <= $${params.length}::timestamptz`);
  }
  const whereDate =
    dateClauses.length > 0 ? `AND ${dateClauses.join(" AND ")}` : "";

  const [inventory, salesSummary, evolutionRes, channelRes, rotationRes, partnerPendingRes, lotCostRes] =
    await Promise.all([
      getInventorySummary(),
      query<{
        recognized_revenue_clp: string;
        recognized_net_clp: string;
        recognized_iva_clp: string;
        recognized_sales_count: string;
        pending_orders_count: string;
        pending_orders_clp: string;
        cogs_clp: string;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE THEN s.total_clp ELSE 0 END), 0) AS recognized_revenue_clp,
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE THEN s.net_amount_clp ELSE 0 END), 0) AS recognized_net_clp,
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE THEN s.iva_amount_clp ELSE 0 END), 0) AS recognized_iva_clp,
           COUNT(CASE WHEN s.is_recognized_sale = TRUE THEN 1 END) AS recognized_sales_count,
           COUNT(CASE WHEN s.status = 'PENDIENTE' THEN 1 END) AS pending_orders_count,
           COALESCE(SUM(CASE WHEN s.status = 'PENDIENTE' THEN s.total_clp ELSE 0 END), 0) AS pending_orders_clp,
           COALESCE((
             SELECT SUM(si.quantity_units * si.unit_cost_snapshot_clp)
             FROM sale_items si
             INNER JOIN sales s2 ON s2.id = si.sale_id
             WHERE s2.is_recognized_sale = TRUE ${whereDate.replace(/s\./g, "s2.")}
           ), 0) AS cogs_clp
         FROM sales s
         WHERE 1=1 ${whereDate}`,
        params
      ),
      query<{
        bucket: string;
        sales_count: string;
        units_sold: string;
        revenue_gross_clp: string;
        revenue_net_clp: string;
        revenue_iva_clp: string;
      }>(
        `WITH daily_sales AS (
           SELECT
             DATE_TRUNC('day', s.sale_date) AS day_bucket,
             COUNT(*) AS sales_count,
             COALESCE(SUM(s.total_clp), 0) AS revenue_gross_clp,
             COALESCE(SUM(s.net_amount_clp), 0) AS revenue_net_clp,
             COALESCE(SUM(s.iva_amount_clp), 0) AS revenue_iva_clp
           FROM sales s
           WHERE s.is_recognized_sale = TRUE ${whereDate}
           GROUP BY DATE_TRUNC('day', s.sale_date)
         ),
         daily_units AS (
           SELECT
             DATE_TRUNC('day', s.sale_date) AS day_bucket,
             COALESCE(SUM(si.quantity_units), 0) AS units_sold
           FROM sales s
           INNER JOIN sale_items si ON si.sale_id = s.id
           WHERE s.is_recognized_sale = TRUE ${whereDate}
           GROUP BY DATE_TRUNC('day', s.sale_date)
         )
         SELECT
           TO_CHAR(ds.day_bucket, 'YYYY-MM-DD') AS bucket,
           ds.sales_count,
           COALESCE(du.units_sold, 0) AS units_sold,
           ds.revenue_gross_clp,
           ds.revenue_net_clp,
           ds.revenue_iva_clp
         FROM daily_sales ds
         LEFT JOIN daily_units du ON du.day_bucket = ds.day_bucket
         ORDER BY ds.day_bucket ASC
         LIMIT 60`,
        params
      ),
      query<{
        channel_code: string;
        channel_name: string;
        sales_count: string;
        revenue_clp: string;
        units_sold: string;
      }>(
        `SELECT
           sc.code AS channel_code,
           sc.name AS channel_name,
           COUNT(DISTINCT s.id) AS sales_count,
           COALESCE((
             SELECT SUM(s2.total_clp) FROM sales s2
             WHERE s2.channel_code = sc.code AND s2.is_recognized_sale = TRUE
               ${whereDate.replace(/s\./g, "s2.")}
           ), 0) AS revenue_clp,
           COALESCE(SUM(si.quantity_units), 0) AS units_sold
         FROM sales_channels sc
         LEFT JOIN sales s ON s.channel_code = sc.code AND s.is_recognized_sale = TRUE ${whereDate}
         LEFT JOIN sale_items si ON si.sale_id = s.id
         GROUP BY sc.code, sc.name
         ORDER BY revenue_clp DESC`,
        params
      ),
      query<{
        bucket: string;
        movement_type: string;
        units: string;
      }>(
        `SELECT
           TO_CHAR(DATE_TRUNC('day', movement_date), 'YYYY-MM-DD') AS bucket,
           movement_type,
           COALESCE(SUM(quantity_units), 0) AS units
         FROM inventory_movements
         GROUP BY DATE_TRUNC('day', movement_date), movement_type
         ORDER BY DATE_TRUNC('day', movement_date) ASC
         LIMIT 90`
      ),
      query<{ partner_collected: string; partner_settled: string }>(
        `SELECT
           COALESCE((SELECT SUM(total_clp) FROM sales WHERE partner_id IS NOT NULL AND is_recognized_sale = TRUE), 0) AS partner_collected,
           COALESCE((SELECT SUM(amount_clp) FROM partner_settlements WHERE status = 'CONFIRMADA'), 0) AS partner_settled`
      ),
      query<{
        est_min: string;
        est_max: string;
        actual_gross: string;
      }>(
        `SELECT
           COALESCE(SUM(estimated_total_cost_min_clp), 0) AS est_min,
           COALESCE(SUM(estimated_total_cost_max_clp), 0) AS est_max,
           COALESCE(SUM(actual_total_cost_gross_clp), 0) AS actual_gross
         FROM inventory_lots`
      ),
    ]);

  const sRow = salesSummary.rows[0];
  const recognizedRevenueClp = roundMoney(sRow?.recognized_revenue_clp ?? 0);
  const cogsClp = roundMoney(sRow?.cogs_clp ?? 0);
  const estimatedMarginClp = roundMoney(recognizedRevenueClp - cogsClp);
  const estimatedMarginPercent =
    recognizedRevenueClp > 0
      ? Math.round((estimatedMarginClp / recognizedRevenueClp) * 1000) / 10
      : 0;

  const estMin = roundMoney(lotCostRes.rows[0]?.est_min ?? 0);
  const estMax = roundMoney(lotCostRes.rows[0]?.est_max ?? 0);
  const actualGross = roundMoney(lotCostRes.rows[0]?.actual_gross ?? 0);
  const inventoryCostClp =
    actualGross > 0 ? actualGross : roundMoney((estMin + estMax) / 2);

  const pendingSettlementClp = roundMoney(
    Number(partnerPendingRes.rows[0]?.partner_collected ?? 0) -
      Number(partnerPendingRes.rows[0]?.partner_settled ?? 0)
  );

  // Stock distribution chart data
  const stockDistribution = [
    {
      label: "Bodega Central",
      units: inventory.warehouse.units,
      weightKg: inventory.warehouse.weightKg,
      color: "#143326",
    },
    {
      label: "En Socios (Consignación)",
      units: inventory.partnersConsignment.units,
      weightKg: inventory.partnersConsignment.weightKg,
      color: "#2D6A4F",
    },
    {
      label: "Reservado",
      units: inventory.reserved.units,
      weightKg: inventory.reserved.weightKg,
      color: "#B07D3C",
    },
    {
      label: "Vendido",
      units: inventory.sold.units,
      weightKg: inventory.sold.weightKg,
      color: "#9E2A2B",
    },
    {
      label: "Muestras / Regalos / Merma",
      units: inventory.consumedSamplesGiftsShrinkage.units,
      weightKg: inventory.consumedSamplesGiftsShrinkage.weightKg,
      color: "#6E5D4F",
    },
  ];

  const isAdmin = actor.role === "ADMIN";

  return {
    scope: "GLOBAL" as const,
    period,
    dateRange: { fromDate, toDate },
    pricing,
    kpis: {
      physicalTotalUnits: inventory.physicalTotal.units,
      physicalTotalKg: inventory.physicalTotal.weightKg,
      warehouseUnits: inventory.warehouse.units,
      warehouseKg: inventory.warehouse.weightKg,
      partnersConsignmentUnits: inventory.partnersConsignment.units,
      partnersConsignmentKg: inventory.partnersConsignment.weightKg,
      reservedUnits: inventory.reserved.units,
      reservedKg: inventory.reserved.weightKg,
      soldUnits: inventory.sold.units,
      soldKg: inventory.sold.weightKg,
      reconciled: inventory.reconciliation.isReconciled,
      pendingOrdersCount: Number(sRow?.pending_orders_count ?? 0),
      pendingOrdersClp: roundMoney(sRow?.pending_orders_clp ?? 0),
      // Financial metrics exposed only to ADMIN (operators see operational counts)
      accumulatedRevenueClp: isAdmin ? recognizedRevenueClp : null,
      inventoryCostClp: isAdmin ? inventoryCostClp : null,
      inventoryCostPreliminary: actualGross === 0,
      inventoryCostRangeClp: isAdmin ? { min: estMin, max: estMax } : null,
      estimatedMarginClp: isAdmin ? estimatedMarginClp : null,
      estimatedMarginPercent: isAdmin ? estimatedMarginPercent : null,
      pendingSettlementsClp: isAdmin ? pendingSettlementClp : null,
    },
    charts: {
      salesEvolution: evolutionRes.rows.map((r) => ({
        date: r.bucket,
        salesCount: Number(r.sales_count),
        unitsSold: Number(r.units_sold),
        revenueGrossClp: roundMoney(r.revenue_gross_clp),
        revenueNetClp: roundMoney(r.revenue_net_clp),
        revenueIvaClp: roundMoney(r.revenue_iva_clp),
      })),
      salesByChannel: channelRes.rows.map((r) => ({
        channelCode: r.channel_code,
        channelName: r.channel_name,
        salesCount: Number(r.sales_count),
        unitsSold: Number(r.units_sold),
        revenueClp: roundMoney(r.revenue_clp),
      })),
      inventoryRotation: rotationRes.rows.map((r) => ({
        date: r.bucket,
        movementType: r.movement_type,
        units: Number(r.units),
      })),
      stockDistribution,
    },
  };
}
