import { query, withTransaction } from "@/lib/db";
import { logAudit, type SessionUser } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { fromNetCLP, roundMoney, splitGrossCLP } from "@/lib/money";

export interface FinancialOverviewDTO {
  investment: {
    preliminaryRangeMinClp: number;
    preliminaryRangeMaxClp: number;
    estimatedMidpointClp: number;
    registeredLotCostsNetClp: number;
    registeredLotCostsIvaClp: number;
    registeredLotCostsGrossClp: number;
    usingPreliminaryEstimates: boolean;
    effectiveInventoryAcquisitionCostClp: number;
    effectiveUnitCostClp: number;
    unitCostRangeMinClp: number;
    unitCostRangeMaxClp: number;
  };
  revenue: {
    recognizedGrossClp: number;
    recognizedNetClp: number;
    recognizedIvaClp: number;
    recognizedUnits: number;
    recognizedSalesCount: number;
    pendingOrdersGrossClp: number;
    pendingOrdersCount: number;
  };
  receivablesAndSettlements: {
    directAccountsReceivableClp: number;
    partnerCollectedClp: number;
    partnerSettledClp: number;
    partnerPendingSettlementClp: number;
    totalCashCollectedClp: number;
  };
  marginsAndProfit: {
    estimatedCogsClp: number;
    grossMarginClp: number;
    grossMarginPercent: number;
    operationalExpensesNetClp: number;
    operationalExpensesIvaClp: number;
    operationalExpensesGrossClp: number;
    totalDisbursementsPaidClp: number;
    operatingProfitClp: number;
    ivaBalancePayableClp: number;
  };
  channelProfitability: Array<{
    channelCode: string;
    channelName: string;
    salesCount: number;
    unitsSold: number;
    revenueGrossClp: number;
    revenueNetClp: number;
    cogsClp: number;
    grossMarginClp: number;
    grossMarginPercent: number;
  }>;
  lotCosts: Array<{
    id: string;
    lotId: string;
    lotCode: string;
    category: string;
    description: string;
    netAmountClp: number;
    ivaAmountClp: number;
    grossAmountClp: number;
    isPreliminary: boolean;
    isPaid: boolean;
    incurredAt: string;
    documentRef: string | null;
  }>;
  operationalExpenses: Array<{
    id: string;
    category: string;
    description: string;
    netAmountClp: number;
    ivaAmountClp: number;
    grossAmountClp: number;
    isPaid: boolean;
    incurredAt: string;
    documentRef: string | null;
  }>;
}

/**
 * Computes complete financial overview distinguishing IVA, net costs, gross costs,
 * preliminary vs real importation costs, disbursements, receivables, settlements, and channel profitability.
 * Strictly ADMIN only.
 */
export async function getFinancialOverview(
  actor: SessionUser,
  filters?: { fromDate?: string; toDate?: string }
): Promise<FinancialOverviewDTO> {
  if (actor.role !== "ADMIN") {
    await logAudit({
      user: actor,
      action: "AUTH_FORBIDDEN",
      entityType: "FINANCES",
      metadata: { reason: "Non-admin attempted to access global finances" },
    }).catch(() => {});
    throw new DomainError(
      "Solo un administrador puede consultar el módulo de finanzas y rentabilidad global.",
      403,
      "FORBIDDEN_FINANCES"
    );
  }

  const dateConditions: string[] = [];
  const dateParams: unknown[] = [];
  if (filters?.fromDate) {
    dateParams.push(filters.fromDate);
    dateConditions.push(`s.sale_date >= $${dateParams.length}::timestamptz`);
  }
  if (filters?.toDate) {
    dateParams.push(filters.toDate);
    dateConditions.push(`s.sale_date <= $${dateParams.length}::timestamptz`);
  }
  const saleDateFilter =
    dateConditions.length > 0 ? `AND ${dateConditions.join(" AND ")}` : "";

  const [lotsAgg, lotCostsList, expensesList, salesAgg, cogsAgg, channelAgg, partnerAgg] =
    await Promise.all([
      query<{
        total_initial_units: string;
        est_min: string;
        est_max: string;
        unit_min: string;
        unit_max: string;
        has_preliminary: boolean;
      }>(
        `SELECT
           COALESCE(SUM(initial_units), 0) AS total_initial_units,
           COALESCE(SUM(estimated_total_cost_min_clp), 0) AS est_min,
           COALESCE(SUM(estimated_total_cost_max_clp), 0) AS est_max,
           COALESCE(MIN(estimated_unit_cost_min_clp), 0) AS unit_min,
           COALESCE(MAX(estimated_unit_cost_max_clp), 0) AS unit_max,
           COALESCE(BOOL_OR(cost_is_preliminary), TRUE) AS has_preliminary
         FROM inventory_lots`
      ),
      query<{
        id: string;
        lot_id: string;
        lot_code: string;
        category: string;
        description: string;
        net_amount_clp: string;
        iva_amount_clp: string;
        gross_amount_clp: string;
        is_preliminary: boolean;
        is_paid: boolean;
        incurred_at: Date;
        document_ref: string | null;
      }>(
        `SELECT lc.id, lc.lot_id, l.lot_code, lc.category, lc.description,
                lc.net_amount_clp, lc.iva_amount_clp, lc.gross_amount_clp,
                lc.is_preliminary, lc.is_paid, lc.incurred_at, lc.document_ref
         FROM lot_costs lc
         INNER JOIN inventory_lots l ON l.id = lc.lot_id
         ORDER BY lc.incurred_at DESC`
      ),
      query<{
        id: string;
        category: string;
        description: string;
        net_amount_clp: string;
        iva_amount_clp: string;
        gross_amount_clp: string;
        is_paid: boolean;
        incurred_at: Date;
        document_ref: string | null;
      }>(
        `SELECT id, category, description, net_amount_clp, iva_amount_clp,
                gross_amount_clp, is_paid, incurred_at, document_ref
         FROM operational_expenses
         ORDER BY incurred_at DESC`
      ),
      query<{
        rec_gross: string;
        rec_net: string;
        rec_iva: string;
        rec_count: string;
        pending_gross: string;
        pending_count: string;
        direct_ar: string;
        direct_paid: string;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE THEN s.total_clp ELSE 0 END), 0) AS rec_gross,
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE THEN s.net_amount_clp ELSE 0 END), 0) AS rec_net,
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE THEN s.iva_amount_clp ELSE 0 END), 0) AS rec_iva,
           COUNT(CASE WHEN s.is_recognized_sale = TRUE THEN 1 END) AS rec_count,
           COALESCE(SUM(CASE WHEN s.status = 'PENDIENTE' THEN s.total_clp ELSE 0 END), 0) AS pending_gross,
           COUNT(CASE WHEN s.status = 'PENDIENTE' THEN 1 END) AS pending_count,
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE AND s.partner_id IS NULL THEN GREATEST(0, s.total_clp - s.amount_paid_clp) ELSE 0 END), 0) AS direct_ar,
           COALESCE(SUM(CASE WHEN s.is_recognized_sale = TRUE AND s.partner_id IS NULL THEN s.amount_paid_clp ELSE 0 END), 0) AS direct_paid
         FROM sales s
         WHERE 1=1 ${saleDateFilter}`,
        dateParams
      ),
      query<{ units_sold: string; cogs_clp: string }>(
        `SELECT
           COALESCE(SUM(si.quantity_units), 0) AS units_sold,
           COALESCE(SUM(si.quantity_units * si.unit_cost_snapshot_clp), 0) AS cogs_clp
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.is_recognized_sale = TRUE ${saleDateFilter}`,
        dateParams
      ),
      query<{
        channel_code: string;
        channel_name: string;
        sales_count: string;
        units_sold: string;
        revenue_gross: string;
        revenue_net: string;
        cogs_clp: string;
      }>(
        `SELECT
           sc.code AS channel_code,
           sc.name AS channel_name,
           COUNT(DISTINCT s.id) AS sales_count,
           COALESCE(SUM(si.quantity_units), 0) AS units_sold,
           COALESCE(SUM(s.total_clp) / NULLIF(COUNT(si.id), 0) * COUNT(si.id), 0) AS unused,
           COALESCE((
             SELECT SUM(s2.total_clp)
             FROM sales s2
             WHERE s2.channel_code = sc.code AND s2.is_recognized_sale = TRUE
               ${saleDateFilter.replace(/s\./g, "s2.")}
           ), 0) AS revenue_gross,
           COALESCE((
             SELECT SUM(s2.net_amount_clp)
             FROM sales s2
             WHERE s2.channel_code = sc.code AND s2.is_recognized_sale = TRUE
               ${saleDateFilter.replace(/s\./g, "s2.")}
           ), 0) AS revenue_net,
           COALESCE(SUM(si.quantity_units * si.unit_cost_snapshot_clp), 0) AS cogs_clp
         FROM sales_channels sc
         LEFT JOIN sales s ON s.channel_code = sc.code AND s.is_recognized_sale = TRUE ${saleDateFilter}
         LEFT JOIN sale_items si ON si.sale_id = s.id
         GROUP BY sc.code, sc.name
         ORDER BY revenue_gross DESC`,
        dateParams
      ),
      query<{ partner_collected: string; partner_settled: string }>(
        `SELECT
           COALESCE((SELECT SUM(total_clp) FROM sales WHERE partner_id IS NOT NULL AND is_recognized_sale = TRUE), 0) AS partner_collected,
           COALESCE((SELECT SUM(amount_clp) FROM partner_settlements WHERE status = 'CONFIRMADA'), 0) AS partner_settled`
      ),
    ]);

  const lRow = lotsAgg.rows[0];
  const totalInitialUnits = Number(lRow?.total_initial_units ?? 0);
  const estMin = roundMoney(lRow?.est_min ?? 0);
  const estMax = roundMoney(lRow?.est_max ?? 0);
  const estMidpoint = roundMoney((estMin + estMax) / 2);

  let lotCostsNet = 0;
  let lotCostsIva = 0;
  let lotCostsGross = 0;
  let lotCostsPaid = 0;
  for (const lc of lotCostsList.rows) {
    lotCostsNet = roundMoney(lotCostsNet + Number(lc.net_amount_clp));
    lotCostsIva = roundMoney(lotCostsIva + Number(lc.iva_amount_clp));
    lotCostsGross = roundMoney(lotCostsGross + Number(lc.gross_amount_clp));
    if (lc.is_paid) {
      lotCostsPaid = roundMoney(lotCostsPaid + Number(lc.gross_amount_clp));
    }
  }

  const usingPreliminaryEstimates = lotCostsGross === 0;
  const effectiveAcquisitionCost = usingPreliminaryEstimates
    ? estMidpoint
    : lotCostsGross;
  const effectiveUnitCost =
    totalInitialUnits > 0
      ? roundMoney(effectiveAcquisitionCost / totalInitialUnits)
      : 0;

  let expNet = 0;
  let expIva = 0;
  let expGross = 0;
  let expPaid = 0;
  for (const ex of expensesList.rows) {
    expNet = roundMoney(expNet + Number(ex.net_amount_clp));
    expIva = roundMoney(expIva + Number(ex.iva_amount_clp));
    expGross = roundMoney(expGross + Number(ex.gross_amount_clp));
    if (ex.is_paid) {
      expPaid = roundMoney(expPaid + Number(ex.gross_amount_clp));
    }
  }

  const sRow = salesAgg.rows[0];
  const recognizedGrossClp = roundMoney(sRow?.rec_gross ?? 0);
  const recognizedNetClp = roundMoney(sRow?.rec_net ?? 0);
  const recognizedIvaClp = roundMoney(sRow?.rec_iva ?? 0);
  const recognizedUnits = Number(cogsAgg.rows[0]?.units_sold ?? 0);
  const estimatedCogsClp = roundMoney(cogsAgg.rows[0]?.cogs_clp ?? 0);
  const grossMarginClp = roundMoney(recognizedGrossClp - estimatedCogsClp);
  const grossMarginPercent =
    recognizedGrossClp > 0
      ? Math.round((grossMarginClp / recognizedGrossClp) * 1000) / 10
      : 0;

  const partnerCollectedClp = roundMoney(partnerAgg.rows[0]?.partner_collected ?? 0);
  const partnerSettledClp = roundMoney(partnerAgg.rows[0]?.partner_settled ?? 0);
  const partnerPendingSettlementClp = roundMoney(
    partnerCollectedClp - partnerSettledClp
  );
  const directPaidClp = roundMoney(sRow?.direct_paid ?? 0);
  const totalCashCollectedClp = roundMoney(directPaidClp + partnerSettledClp);

  const operatingProfitClp = roundMoney(grossMarginClp - expGross);
  const ivaBalancePayableClp = roundMoney(
    recognizedIvaClp - lotCostsIva - expIva
  );

  return {
    investment: {
      preliminaryRangeMinClp: estMin,
      preliminaryRangeMaxClp: estMax,
      estimatedMidpointClp: estMidpoint,
      registeredLotCostsNetClp: lotCostsNet,
      registeredLotCostsIvaClp: lotCostsIva,
      registeredLotCostsGrossClp: lotCostsGross,
      usingPreliminaryEstimates,
      effectiveInventoryAcquisitionCostClp: effectiveAcquisitionCost,
      effectiveUnitCostClp: effectiveUnitCost,
      unitCostRangeMinClp: roundMoney(lRow?.unit_min ?? 0),
      unitCostRangeMaxClp: roundMoney(lRow?.unit_max ?? 0),
    },
    revenue: {
      recognizedGrossClp,
      recognizedNetClp,
      recognizedIvaClp,
      recognizedUnits,
      recognizedSalesCount: Number(sRow?.rec_count ?? 0),
      pendingOrdersGrossClp: roundMoney(sRow?.pending_gross ?? 0),
      pendingOrdersCount: Number(sRow?.pending_count ?? 0),
    },
    receivablesAndSettlements: {
      directAccountsReceivableClp: roundMoney(sRow?.direct_ar ?? 0),
      partnerCollectedClp,
      partnerSettledClp,
      partnerPendingSettlementClp,
      totalCashCollectedClp,
    },
    marginsAndProfit: {
      estimatedCogsClp,
      grossMarginClp,
      grossMarginPercent,
      operationalExpensesNetClp: expNet,
      operationalExpensesIvaClp: expIva,
      operationalExpensesGrossClp: expGross,
      totalDisbursementsPaidClp: roundMoney(lotCostsPaid + expPaid),
      operatingProfitClp,
      ivaBalancePayableClp,
    },
    channelProfitability: channelAgg.rows.map((c) => {
      const revGross = roundMoney(c.revenue_gross);
      const revNet = roundMoney(c.revenue_net);
      const cogs = roundMoney(c.cogs_clp);
      const margin = roundMoney(revGross - cogs);
      return {
        channelCode: c.channel_code,
        channelName: c.channel_name,
        salesCount: Number(c.sales_count),
        unitsSold: Number(c.units_sold),
        revenueGrossClp: revGross,
        revenueNetClp: revNet,
        cogsClp: cogs,
        grossMarginClp: margin,
        grossMarginPercent:
          revGross > 0 ? Math.round((margin / revGross) * 1000) / 10 : 0,
      };
    }),
    lotCosts: lotCostsList.rows.map((lc) => ({
      id: lc.id,
      lotId: lc.lot_id,
      lotCode: lc.lot_code,
      category: lc.category,
      description: lc.description,
      netAmountClp: roundMoney(lc.net_amount_clp),
      ivaAmountClp: roundMoney(lc.iva_amount_clp),
      grossAmountClp: roundMoney(lc.gross_amount_clp),
      isPreliminary: lc.is_preliminary,
      isPaid: lc.is_paid,
      incurredAt: lc.incurred_at.toISOString(),
      documentRef: lc.document_ref,
    })),
    operationalExpenses: expensesList.rows.map((ex) => ({
      id: ex.id,
      category: ex.category,
      description: ex.description,
      netAmountClp: roundMoney(ex.net_amount_clp),
      ivaAmountClp: roundMoney(ex.iva_amount_clp),
      grossAmountClp: roundMoney(ex.gross_amount_clp),
      isPaid: ex.is_paid,
      incurredAt: ex.incurred_at.toISOString(),
      documentRef: ex.document_ref,
    })),
  };
}

/**
 * Registers a real or importation cost component on a lot (or distributed across multiple lots)
 * and updates the lot's actual cost aggregates.
 */
export async function registerLotCost(
  input: {
    lotId?: string;
    distributeAcrossLotIds?: string[];
    category:
      | "COMPRA_CAFE"
      | "FLETE_INTERNACIONAL"
      | "ADUANA_ARANCEL"
      | "IVA_IMPORTACION"
      | "TRANSPORTE_LOCAL"
      | "EMPAQUE"
      | "TUESTE"
      | "OTRO_COSTO_LOTE";
    description: string;
    amountClp: number;
    amountMode: "NET" | "GROSS";
    applyIva?: boolean;
    isPreliminary?: boolean;
    isPaid?: boolean;
    documentRef?: string | null;
    incurredAt?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede registrar costos de lotes e importación.",
      403,
      "FORBIDDEN"
    );
  }

  const targetLotIds =
    input.distributeAcrossLotIds && input.distributeAcrossLotIds.length > 0
      ? input.distributeAcrossLotIds
      : input.lotId
        ? [input.lotId]
        : [];

  if (targetLotIds.length === 0) {
    throw new DomainError("Debe seleccionar al menos un lote.", 400, "LOT_REQUIRED");
  }

  const totalSplit =
    input.amountMode === "GROSS"
      ? splitGrossCLP(input.amountClp)
      : fromNetCLP(input.amountClp, input.applyIva ?? true);

  return withTransaction(async (client) => {
    const lotsRes = await query<{ id: string; initial_weight_kg: string }>(
      "SELECT id, initial_weight_kg FROM inventory_lots WHERE id = ANY($1::uuid[])",
      [targetLotIds],
      client
    );
    if (lotsRes.rows.length !== targetLotIds.length) {
      throw new DomainError("Uno o más lotes no existen.", 404, "LOT_NOT_FOUND");
    }

    const totalWeight = lotsRes.rows.reduce(
      (sum, l) => sum + Number(l.initial_weight_kg),
      0
    );

    const createdIds: string[] = [];
    const incurredAt = input.incurredAt
      ? new Date(input.incurredAt).toISOString()
      : new Date().toISOString();

    for (const lot of lotsRes.rows) {
      const share =
        totalWeight > 0
          ? Number(lot.initial_weight_kg) / totalWeight
          : 1 / lotsRes.rows.length;
      const netShare = roundMoney(totalSplit.net * share);
      const ivaShare = roundMoney(totalSplit.iva * share);
      const grossShare = roundMoney(netShare + ivaShare);

      const ins = await query<{ id: string }>(
        `INSERT INTO lot_costs (
           lot_id, category, description, net_amount_clp, iva_amount_clp,
           gross_amount_clp, is_preliminary, is_paid, incurred_at, document_ref, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          lot.id,
          input.category,
          input.description.trim(),
          netShare,
          ivaShare,
          grossShare,
          Boolean(input.isPreliminary),
          input.isPaid ?? true,
          incurredAt,
          input.documentRef?.trim() || null,
          actor.id,
        ],
        client
      );
      createdIds.push(ins.rows[0].id);

      // Recompute lot actual totals
      const sumRes = await query<{
        net_sum: string;
        iva_sum: string;
        gross_sum: string;
        any_confirmed: boolean;
      }>(
        `SELECT
           COALESCE(SUM(net_amount_clp), 0) AS net_sum,
           COALESCE(SUM(iva_amount_clp), 0) AS iva_sum,
           COALESCE(SUM(gross_amount_clp), 0) AS gross_sum,
           COALESCE(BOOL_OR(NOT is_preliminary), FALSE) AS any_confirmed
         FROM lot_costs
         WHERE lot_id = $1`,
        [lot.id],
        client
      );

      await query(
        `UPDATE inventory_lots
         SET
           actual_total_cost_net_clp = $1,
           actual_iva_clp = $2,
           actual_total_cost_gross_clp = $3,
           cost_is_preliminary = NOT $4,
           updated_at = NOW()
         WHERE id = $5`,
        [
          roundMoney(sumRes.rows[0].net_sum),
          roundMoney(sumRes.rows[0].iva_sum),
          roundMoney(sumRes.rows[0].gross_sum),
          sumRes.rows[0].any_confirmed,
          lot.id,
        ],
        client
      );
    }

    await logAudit(
      {
        user: actor,
        action: "LOT_COST_CREATE",
        entityType: "LOT_COST",
        entityId: createdIds[0],
        afterData: {
          lotIds: targetLotIds,
          category: input.category,
          ...totalSplit,
        },
      },
      client
    );

    return { createdIds, ...totalSplit };
  });
}

/**
 * Registers an operational expense with clean Net / IVA / Gross distinction.
 */
export async function registerOperationalExpense(
  input: {
    category:
      | "LOGISTICA_DESPACHO"
      | "MARKETING"
      | "EMPAQUE_ENVIO"
      | "PLATAFORMA_TI"
      | "ADMINISTRACION"
      | "COMISIONES"
      | "OTRO";
    description: string;
    amountClp: number;
    amountMode: "NET" | "GROSS";
    applyIva?: boolean;
    isPaid?: boolean;
    documentRef?: string | null;
    incurredAt?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede registrar gastos operacionales.",
      403,
      "FORBIDDEN"
    );
  }

  const split =
    input.amountMode === "GROSS"
      ? splitGrossCLP(input.amountClp)
      : fromNetCLP(input.amountClp, input.applyIva ?? true);

  const incurredAt = input.incurredAt
    ? new Date(input.incurredAt).toISOString()
    : new Date().toISOString();

  const res = await query<{ id: string }>(
    `INSERT INTO operational_expenses (
       category, description, net_amount_clp, iva_amount_clp, gross_amount_clp,
       is_paid, incurred_at, document_ref, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      input.category,
      input.description.trim(),
      split.net,
      split.iva,
      split.gross,
      input.isPaid ?? true,
      incurredAt,
      input.documentRef?.trim() || null,
      actor.id,
    ]
  );

  await logAudit({
    user: actor,
    action: "EXPENSE_CREATE",
    entityType: "OPERATIONAL_EXPENSE",
    entityId: res.rows[0].id,
    afterData: { category: input.category, ...split },
  }).catch(() => {});

  return { id: res.rows[0].id, ...split };
}
