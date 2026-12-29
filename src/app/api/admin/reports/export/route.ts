import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { DomainError, handleApiError } from "@/lib/domain-errors";
import {
  buildReportDataset,
  datasetToCsv,
  datasetToExcel,
  type ReportType,
} from "@/lib/services/reports";

const ALLOWED_TYPES = new Set<ReportType>([
  "inventory",
  "movements",
  "sales_period",
  "sales_channel",
  "partners_inventory",
  "settlements",
  "b2b_customers",
  "profitability",
]);

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const sp = request.nextUrl.searchParams;
    const type = (sp.get("type") || "inventory") as ReportType;
    const format = (sp.get("format") || "csv").toLowerCase();

    if (!ALLOWED_TYPES.has(type)) {
      throw new DomainError(
        `Tipo de reporte no soportado: ${type}`,
        400,
        "INVALID_REPORT_TYPE"
      );
    }

    const dataset = await buildReportDataset(type, user, {
      fromDate: sp.get("from") || undefined,
      toDate: sp.get("to") || undefined,
    });

    const dateSuffix = new Date().toISOString().slice(0, 10);

    if (format === "xlsx" || format === "excel") {
      const buffer = await datasetToExcel(dataset);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${dataset.filenameBase}-${dateSuffix}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const csvBuffer = datasetToCsv(dataset);
    return new NextResponse(new Uint8Array(csvBuffer), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${dataset.filenameBase}-${dateSuffix}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
