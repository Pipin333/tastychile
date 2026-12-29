"use client";

import React, { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";

interface ReportItem {
  type: string;
  title: string;
  description: string;
  roles: string[];
}

const REPORTS: ReportItem[] = [
  {
    type: "inventory",
    title: "Inventario Actual Multiubicación",
    description: "Stock consolidado en bodega central, socios, reservado y vendido.",
    roles: ["ADMIN", "OPERADOR"],
  },
  {
    type: "movements",
    title: "Movimientos Históricos de Inventario",
    description: "Ledger completo inmutable con responsables, lotes y motivos.",
    roles: ["ADMIN", "OPERADOR"],
  },
  {
    type: "sales_period",
    title: "Ventas por Período",
    description: "Detalle de operaciones B2C/B2B con neto, IVA, descuentos y estado.",
    roles: ["ADMIN", "SOCIO", "OPERADOR"],
  },
  {
    type: "sales_channel",
    title: "Ventas por Canal",
    description: "Desglose de ingresos, unidades y margen por canal comercial.",
    roles: ["ADMIN"],
  },
  {
    type: "partners_inventory",
    title: "Inventario y Saldos por Socio",
    description: "Unidades entregadas, vendidas, disponibles y saldos por rendir.",
    roles: ["ADMIN", "SOCIO"],
  },
  {
    type: "settlements",
    title: "Rendiciones de Socios",
    description: "Historial completo de rendiciones, métodos de pago y comprobantes.",
    roles: ["ADMIN", "SOCIO"],
  },
  {
    type: "b2b_customers",
    title: "Clientes y Prospectos B2B",
    description: "Directorio CRM con etapa de pipeline, consumo estimado y muestras.",
    roles: ["ADMIN", "OPERADOR"],
  },
  {
    type: "profitability",
    title: "Rentabilidad y Finanzas",
    description: "Inversión, costos reales vs preliminares, IVA, margen bruto y utilidad.",
    roles: ["ADMIN"],
  },
];

export default function ReportsClient({ userRole }: { userRole: string }) {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const visibleReports = REPORTS.filter((r) => r.roles.includes(userRole));

  const buildUrl = (type: string, format: "csv" | "xlsx") => {
    const params = new URLSearchParams({ type, format });
    if (fromDate) params.set("from", new Date(fromDate).toISOString());
    if (toDate) params.set("to", new Date(toDate + "T23:59:59").toISOString());
    return `/api/admin/reports/export?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold">
          Reportes y Exportaciones
        </p>
        <h1 className="text-2xl font-bold text-[#143326]">
          Descarga de Informes CSV y Excel (.xlsx)
        </h1>
      </div>

      {/* Optional Date Range Filter */}
      <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-semibold text-[#143326] mb-1">
            Desde (opcional)
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-1.5 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#143326] mb-1">
            Hasta (opcional)
          </label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-1.5 text-xs"
          />
        </div>
        {(fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setFromDate("");
              setToDate("");
            }}
            className="text-xs font-semibold text-[#9E2A2B] hover:underline py-2"
          >
            Limpiar fechas
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleReports.map((r) => (
          <article
            key={r.type}
            className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs"
          >
            <div>
              <h2 className="text-base font-bold text-[#143326]">{r.title}</h2>
              <p className="text-xs text-[#6E5D4F] mt-1">{r.description}</p>
            </div>
            <div className="flex gap-2">
              <a
                href={buildUrl(r.type, "xlsx")}
                className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] text-xs font-semibold py-2.5 px-3 rounded-lg transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Descargar Excel (.xlsx)
              </a>
              <a
                href={buildUrl(r.type, "csv")}
                className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#F3ECE1] hover:bg-[#EFE4D2] text-[#143326] border border-[#DFD3C3] text-xs font-semibold py-2.5 px-3 rounded-lg transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                Descargar CSV
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
