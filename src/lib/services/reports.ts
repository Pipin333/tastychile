import ExcelJS from "exceljs";
import type { SessionUser } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { getInventorySummary, listInventoryMovements } from "./inventory";
import { listPartners, listSettlements } from "./partners";
import { listSales } from "./sales";
import { listCustomers } from "./crm";
import { getFinancialOverview } from "./finances";

export type ReportType =
  | "inventory"
  | "movements"
  | "sales_period"
  | "sales_channel"
  | "partners_inventory"
  | "settlements"
  | "b2b_customers"
  | "profitability";

export interface ReportDataset {
  title: string;
  filenameBase: string;
  columns: Array<{ header: string; key: string; width?: number }>;
  rows: Array<Record<string, string | number | boolean | null>>;
}

/**
 * Builds structured tabular data for each exportable report with strict RBAC checks.
 */
export async function buildReportDataset(
  reportType: ReportType,
  actor: SessionUser,
  filters?: { fromDate?: string; toDate?: string }
): Promise<ReportDataset> {
  if (actor.role === "SOCIO") {
    if (!["partners_inventory", "settlements", "sales_period"].includes(reportType)) {
      throw new DomainError(
        "No tienes permisos para exportar este reporte.",
        403,
        "FORBIDDEN_REPORT"
      );
    }
  }

  if (reportType === "profitability" && actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede exportar el reporte de rentabilidad.",
      403,
      "FORBIDDEN_REPORT"
    );
  }

  switch (reportType) {
    case "inventory": {
      const summary = await getInventorySummary();
      return {
        title: "Inventario Actual Multiubicación",
        filenameBase: "selva-alta-inventario-actual",
        columns: [
          { header: "Código Ubicación", key: "code", width: 32 },
          { header: "Ubicación", key: "name", width: 38 },
          { header: "Tipo", key: "locationType", width: 22 },
          { header: "Bolsas (250g)", key: "units", width: 16 },
          { header: "Peso (kg)", key: "weightKg", width: 14 },
        ],
        rows: summary.locations.map((loc) => ({
          code: loc.code,
          name: loc.name,
          locationType: loc.locationType,
          units: loc.units,
          weightKg: loc.weightKg,
        })),
      };
    }

    case "movements": {
      const movements = await listInventoryMovements({
        fromDate: filters?.fromDate,
        toDate: filters?.toDate,
        limit: 500,
      });
      return {
        title: "Movimientos Históricos de Inventario",
        filenameBase: "selva-alta-movimientos-inventario",
        columns: [
          { header: "Código", key: "movementCode", width: 22 },
          { header: "Fecha", key: "movementDate", width: 22 },
          { header: "Lote", key: "lotCode", width: 18 },
          { header: "Tipo", key: "movementType", width: 20 },
          { header: "Unidades", key: "quantityUnits", width: 12 },
          { header: "Kg", key: "weightKg", width: 12 },
          { header: "Origen", key: "fromLocation", width: 28 },
          { header: "Destino", key: "toLocation", width: 28 },
          { header: "Responsable", key: "responsible", width: 22 },
          { header: "Motivo", key: "reason", width: 34 },
          { header: "Observaciones", key: "observations", width: 34 },
        ],
        rows: movements.map((m) => ({
          movementCode: m.movementCode,
          movementDate: m.movementDate,
          lotCode: m.lotCode,
          movementType: m.movementType,
          quantityUnits: m.quantityUnits,
          weightKg: m.weightKg,
          fromLocation: m.fromLocationName || "Externo / Proveedor",
          toLocation: m.toLocationName || "-",
          responsible: m.responsibleUserName || "Sistema",
          reason: m.reason,
          observations: m.observations || "",
        })),
      };
    }

    case "sales_period": {
      const sales = await listSales(actor, {
        fromDate: filters?.fromDate,
        toDate: filters?.toDate,
        limit: 500,
      });
      return {
        title: "Ventas y Pedidos por Período",
        filenameBase: "selva-alta-ventas-periodo",
        columns: [
          { header: "Operación", key: "operationNumber", width: 18 },
          { header: "Fecha", key: "saleDate", width: 22 },
          { header: "Tipo", key: "saleType", width: 10 },
          { header: "Canal", key: "channelName", width: 20 },
          { header: "Cliente", key: "customerName", width: 26 },
          { header: "Socio", key: "partnerName", width: 16 },
          { header: "Estado", key: "status", width: 16 },
          { header: "Venta Reconocida", key: "recognized", width: 16 },
          { header: "Bolsas", key: "totalUnits", width: 12 },
          { header: "Kg", key: "totalWeightKg", width: 12 },
          { header: "Precio Unit. CLP", key: "unitPriceClp", width: 16 },
          { header: "Descuento CLP", key: "discountClp", width: 16 },
          { header: "Neto CLP", key: "netClp", width: 16 },
          { header: "IVA CLP", key: "ivaClp", width: 14 },
          { header: "Total CLP", key: "totalClp", width: 16 },
          { header: "Método Pago", key: "paymentMethod", width: 16 },
        ],
        rows: sales.map((s) => ({
          operationNumber: s.operationNumber,
          saleDate: s.saleDate,
          saleType: s.saleType,
          channelName: s.channelName,
          customerName: s.customerName,
          partnerName: s.partnerName || "-",
          status: s.status,
          recognized: s.isRecognizedSale ? "Sí" : "No",
          totalUnits: s.totalUnits,
          totalWeightKg: s.totalWeightKg,
          unitPriceClp: s.unitPriceClp,
          discountClp: s.authorizedDiscountClp,
          netClp: s.netAmountClp,
          ivaClp: s.ivaAmountClp,
          totalClp: s.totalClp,
          paymentMethod: s.paymentMethod,
        })),
      };
    }

    case "sales_channel": {
      const fin = await getFinancialOverview(
        actor.role === "ADMIN" ? actor : actor,
        filters
      );
      return {
        title: "Ventas y Rentabilidad por Canal",
        filenameBase: "selva-alta-ventas-por-canal",
        columns: [
          { header: "Código Canal", key: "channelCode", width: 18 },
          { header: "Canal", key: "channelName", width: 24 },
          { header: "N° Ventas", key: "salesCount", width: 14 },
          { header: "Bolsas Vendidas", key: "unitsSold", width: 16 },
          { header: "Ingresos Brutos CLP", key: "revenueGrossClp", width: 20 },
          { header: "Ingresos Netos CLP", key: "revenueNetClp", width: 20 },
          { header: "Costo Ventas CLP", key: "cogsClp", width: 18 },
          { header: "Margen Bruto CLP", key: "grossMarginClp", width: 18 },
          { header: "Margen %", key: "grossMarginPercent", width: 12 },
        ],
        rows: fin.channelProfitability.map((c) => ({ ...c })),
      };
    }

    case "partners_inventory": {
      const data = await listPartners(actor);
      return {
        title: "Inventario y Saldos por Socio",
        filenameBase: "selva-alta-inventario-socios",
        columns: [
          { header: "Socio", key: "name", width: 20 },
          { header: "Email", key: "email", width: 26 },
          { header: "Recibido (bolsas)", key: "receivedUnits", width: 18 },
          { header: "Vendido (bolsas)", key: "soldUnits", width: 18 },
          { header: "Disponible Individual (bolsas)", key: "availableUnits", width: 26 },
          { header: "Disponible Individual (kg)", key: "availableKg", width: 24 },
          { header: "Pool Conjunto (bolsas)", key: "sharedPoolUnits", width: 22 },
          { header: "Recaudado CLP", key: "collectedClp", width: 18 },
          { header: "Rendido CLP", key: "settledClp", width: 18 },
          { header: "Saldo Pendiente CLP", key: "pendingSettlementClp", width: 20 },
        ],
        rows: data.partners.map((p) => ({
          name: p.name,
          email: p.email || "",
          receivedUnits: p.receivedUnits,
          soldUnits: p.soldUnits,
          availableUnits: p.availableUnits,
          availableKg: p.availableKg,
          sharedPoolUnits: p.sharedPoolUnits,
          collectedClp: p.collectedClp,
          settledClp: p.settledClp,
          pendingSettlementClp: p.pendingSettlementClp,
        })),
      };
    }

    case "settlements": {
      const settlements = await listSettlements(actor);
      return {
        title: "Rendiciones de Socios",
        filenameBase: "selva-alta-rendiciones",
        columns: [
          { header: "Código", key: "settlementCode", width: 20 },
          { header: "Fecha", key: "settlementDate", width: 22 },
          { header: "Socio", key: "partnerName", width: 18 },
          { header: "Monto CLP", key: "amountClp", width: 16 },
          { header: "Método", key: "paymentMethod", width: 16 },
          { header: "Referencia", key: "referenceNumber", width: 20 },
          { header: "Estado", key: "status", width: 14 },
          { header: "Registrado por", key: "registeredByName", width: 22 },
          { header: "Notas", key: "notes", width: 32 },
        ],
        rows: settlements.map((s) => ({
          settlementCode: s.settlementCode,
          settlementDate: s.settlementDate,
          partnerName: s.partnerName,
          amountClp: s.amountClp,
          paymentMethod: s.paymentMethod,
          referenceNumber: s.referenceNumber || "",
          status: s.status,
          registeredByName: s.registeredByName || "",
          notes: s.notes || "",
        })),
      };
    }

    case "b2b_customers": {
      const crm = await listCustomers({ isB2B: true });
      return {
        title: "Clientes y Prospectos B2B",
        filenameBase: "selva-alta-clientes-b2b",
        columns: [
          { header: "Nombre Comercial", key: "commercialName", width: 28 },
          { header: "Razón Social", key: "legalName", width: 28 },
          { header: "RUT", key: "rut", width: 16 },
          { header: "Tipo", key: "customerType", width: 16 },
          { header: "Estado Pipeline", key: "pipelineStage", width: 20 },
          { header: "Contacto", key: "contactName", width: 22 },
          { header: "Teléfono", key: "phone", width: 18 },
          { header: "Correo", key: "email", width: 26 },
          { header: "Comuna", key: "comuna", width: 18 },
          { header: "Consumo Est. (kg/mes)", key: "estimatedMonthlyKg", width: 20 },
          { header: "Muestras (bolsas)", key: "samplesUnits", width: 18 },
          { header: "Ventas CLP", key: "salesTotalClp", width: 16 },
        ],
        rows: crm.customers.map((c) => ({
          commercialName: c.commercialName,
          legalName: c.legalName || "",
          rut: c.rut || "",
          customerType: c.customerType,
          pipelineStage: c.pipelineStage,
          contactName: c.contactName || "",
          phone: c.phone || "",
          email: c.email || "",
          comuna: c.comuna || "",
          estimatedMonthlyKg: c.estimatedMonthlyKg ?? "",
          samplesUnits: c.samplesUnits,
          salesTotalClp: c.salesTotalClp,
        })),
      };
    }

    case "profitability": {
      const fin = await getFinancialOverview(actor, filters);
      return {
        title: "Resumen Financiero y Rentabilidad",
        filenameBase: "selva-alta-rentabilidad",
        columns: [
          { header: "Indicador", key: "metric", width: 42 },
          { header: "Valor CLP / %", key: "value", width: 22 },
          { header: "Nota", key: "note", width: 46 },
        ],
        rows: [
          {
            metric: "Inversión Inicial / Costo Adquisición Efectivo",
            value: fin.investment.effectiveInventoryAcquisitionCostClp,
            note: fin.investment.usingPreliminaryEstimates
              ? `Estimación preliminar ($${fin.investment.preliminaryRangeMinClp.toLocaleString("es-CL")} - $${fin.investment.preliminaryRangeMaxClp.toLocaleString("es-CL")})`
              : "Costos reales registrados por lote",
          },
          {
            metric: "Costo Unitario Efectivo (por bolsa 250g)",
            value: fin.investment.effectiveUnitCostClp,
            note: fin.investment.usingPreliminaryEstimates
              ? "Estimación preliminar ($4.000 - $4.250)"
              : "Calculado sobre costos reales",
          },
          {
            metric: "Ingresos Reconocidos (Bruto IVA incl.)",
            value: fin.revenue.recognizedGrossClp,
            note: `${fin.revenue.recognizedSalesCount} ventas (${fin.revenue.recognizedUnits} bolsas)`,
          },
          {
            metric: "Ingresos Reconocidos (Neto)",
            value: fin.revenue.recognizedNetClp,
            note: "Sin IVA 19%",
          },
          {
            metric: "IVA Débito Ventas",
            value: fin.revenue.recognizedIvaClp,
            note: "19% Chile",
          },
          {
            metric: "Costo de Ventas (COGS)",
            value: fin.marginsAndProfit.estimatedCogsClp,
            note: "Basado en costo unitario del lote al momento de la venta",
          },
          {
            metric: "Margen Bruto (CLP)",
            value: fin.marginsAndProfit.grossMarginClp,
            note: `${fin.marginsAndProfit.grossMarginPercent}% sobre ventas brutas`,
          },
          {
            metric: "Gastos Operacionales (Bruto)",
            value: fin.marginsAndProfit.operationalExpensesGrossClp,
            note: `Neto: ${fin.marginsAndProfit.operationalExpensesNetClp} / IVA: ${fin.marginsAndProfit.operationalExpensesIvaClp}`,
          },
          {
            metric: "Utilidad Operacional Estimada",
            value: fin.marginsAndProfit.operatingProfitClp,
            note: "Margen bruto menos gastos operacionales",
          },
          {
            metric: "Cuentas por Cobrar Directas",
            value: fin.receivablesAndSettlements.directAccountsReceivableClp,
            note: "Ventas confirmadas directas/B2B pendientes de pago",
          },
          {
            metric: "Rendiciones Pendientes Socios",
            value: fin.receivablesAndSettlements.partnerPendingSettlementClp,
            note: `Recaudado socios: ${fin.receivablesAndSettlements.partnerCollectedClp} / Rendido: ${fin.receivablesAndSettlements.partnerSettledClp}`,
          },
        ],
      };
    }
  }
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes a dataset to UTF-8 BOM CSV (opens cleanly in Excel with Spanish accents).
 */
export function datasetToCsv(dataset: ReportDataset): Buffer {
  const headerLine = dataset.columns
    .map((c) => escapeCsvCell(c.header))
    .join(",");
  const dataLines = dataset.rows.map((row) =>
    dataset.columns.map((c) => escapeCsvCell(row[c.key])).join(",")
  );
  const csvString = "\uFEFF" + [headerLine, ...dataLines].join("\r\n");
  return Buffer.from(csvString, "utf8");
}

/**
 * Serializes a dataset to a styled Excel (.xlsx) workbook in Selva Alta's forest green & cream identity.
 */
export async function datasetToExcel(dataset: ReportDataset): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Selva Alta Roasters ERP";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(dataset.title.slice(0, 31));
  sheet.columns = dataset.columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width || 20,
  }));

  // Style header row in Selva Alta Forest Green (#143326) with Parchment Cream text (#FAF6F0)
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFAF6F0" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF143326" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 24;

  for (const row of dataset.rows) {
    sheet.addRow(row);
  }

  sheet.views = [{ state: "frozen", ySplit: 1 }];

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
