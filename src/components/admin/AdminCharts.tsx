"use client";

import React from "react";
import { formatCLP, formatKg } from "@/lib/money";

export function StockDistributionChart({
  data,
}: {
  data: Array<{ label: string; units: number; weightKg: number; color: string }>;
}) {
  const total = data.reduce((sum, item) => sum + item.units, 0);

  return (
    <div className="space-y-4">
      {/* Stacked bar */}
      <div className="h-5 w-full rounded-full overflow-hidden bg-[#F3ECE1] border border-[#DFD3C3] flex">
        {total > 0 ? (
          data
            .filter((d) => d.units > 0)
            .map((d) => {
              const pct = (d.units / total) * 100;
              return (
                <div
                  key={d.label}
                  style={{ width: `${pct}%`, backgroundColor: d.color }}
                  title={`${d.label}: ${d.units} bolsas (${formatKg(d.weightKg)})`}
                  className="h-full transition-all duration-300"
                />
              );
            })
        ) : (
          <div className="w-full h-full bg-[#DFD3C3]" />
        )}
      </div>

      {/* Legend rows */}
      <div className="space-y-2.5">
        {data.map((item) => {
          const pct = total > 0 ? Math.round((item.units / total) * 1000) / 10 : 0;
          return (
            <div
              key={item.label}
              className="flex items-center justify-between text-xs border-b border-[#DFD3C3]/60 pb-2 last:border-b-0 last:pb-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-3 h-3 rounded-sm flex-shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span className="text-[#2A1B12] font-medium truncate">
                  {item.label}
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono flex-shrink-0">
                <span className="font-bold text-[#143326]">
                  {item.units} u
                </span>
                <span className="text-[#6E5D4F] w-20 text-right">
                  {formatKg(item.weightKg)}
                </span>
                <span className="text-[#9E2A2B] font-semibold w-12 text-right">
                  {pct}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SalesByChannelChart({
  data,
}: {
  data: Array<{
    channelCode: string;
    channelName: string;
    salesCount: number;
    unitsSold: number;
    revenueClp: number;
  }>;
}) {
  const maxRev = Math.max(1, ...data.map((d) => d.revenueClp));

  if (data.every((d) => d.salesCount === 0)) {
    return (
      <p className="text-xs text-[#6E5D4F] py-8 text-center">
        Aún no se registran ventas reconocidas en el período seleccionado.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {data.map((row) => {
        const pct = Math.max(2, (row.revenueClp / maxRev) * 100);
        return (
          <div key={row.channelCode} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#143326]">
                {row.channelName}
              </span>
              <span className="font-mono text-[#2A1B12]">
                {formatCLP(row.revenueClp)}{" "}
                <span className="text-[#6E5D4F]">
                  ({row.unitsSold} bolsas · {row.salesCount} vtas)
                </span>
              </span>
            </div>
            <div className="h-2.5 w-full bg-[#F3ECE1] rounded-full overflow-hidden border border-[#DFD3C3]/70">
              <div
                className="h-full bg-[#1E4D38] rounded-full transition-all duration-300"
                style={{ width: `${row.revenueClp > 0 ? pct : 0}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SalesEvolutionChart({
  data,
}: {
  data: Array<{
    date: string;
    salesCount: number;
    unitsSold: number;
    revenueGrossClp: number;
    revenueNetClp: number;
    revenueIvaClp: number;
  }>;
}) {
  if (data.length === 0) {
    return (
      <p className="text-xs text-[#6E5D4F] py-10 text-center">
        Sin ventas reconocidas en el rango seleccionado para graficar evolución.
      </p>
    );
  }

  const maxGross = Math.max(1, ...data.map((d) => d.revenueGrossClp));

  return (
    <div className="space-y-3">
      <div className="h-44 flex items-end gap-2 pt-4 px-2 bg-[#FAF6F0] border border-[#DFD3C3] rounded-xl overflow-x-auto">
        {data.map((point) => {
          const grossHeight = Math.max(
            6,
            Math.round((point.revenueGrossClp / maxGross) * 120)
          );
          const netHeight = Math.max(
            4,
            Math.round((point.revenueNetClp / maxGross) * 120)
          );
          return (
            <div
              key={point.date}
              className="flex-1 min-w-[44px] flex flex-col items-center gap-1.5"
              title={`${point.date} · Bruto: ${formatCLP(point.revenueGrossClp)} | Neto: ${formatCLP(point.revenueNetClp)} | ${point.unitsSold} bolsas`}
            >
              <span className="font-mono text-[10px] text-[#143326] font-semibold">
                {point.unitsSold}u
              </span>
              <div className="w-full max-w-[34px] flex items-end justify-center gap-0.5 h-[120px]">
                <div
                  className="w-1/2 bg-[#143326] rounded-t"
                  style={{ height: `${grossHeight}px` }}
                />
                <div
                  className="w-1/2 bg-[#9E2A2B] rounded-t"
                  style={{ height: `${netHeight}px` }}
                />
              </div>
              <span className="font-mono text-[10px] text-[#6E5D4F] pb-1">
                {point.date.slice(5)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 text-[11px] text-[#4A3F35]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#143326]" /> Ingreso Bruto CLP
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#9E2A2B]" /> Ingreso Neto (sin IVA)
        </span>
      </div>
    </div>
  );
}

export function InventoryRotationChart({
  data,
}: {
  data: Array<{ date: string; movementType: string; units: number }>;
}) {
  if (data.length === 0) {
    return (
      <p className="text-xs text-[#6E5D4F] py-8 text-center">
        Sin movimientos registrados para calcular rotación.
      </p>
    );
  }

  const byType = new Map<string, number>();
  for (const row of data) {
    byType.set(row.movementType, (byType.get(row.movementType) ?? 0) + row.units);
  }

  const entries = Array.from(byType.entries()).sort((a, b) => b[1] - a[1]);
  const maxUnits = Math.max(1, ...entries.map(([, u]) => u));

  const labels: Record<string, string> = {
    RECEPCION: "Recepciones",
    ENTREGA_SOCIO: "Entregas a Socios",
    ASIGNACION_SOCIO: "Asignaciones Individuales",
    VENTA: "Ventas Reconocidas",
    RESERVA: "Reservas",
    LIBERACION_RESERVA: "Liberaciones de Reserva",
    MUESTRA_COMERCIAL: "Muestras Comerciales",
    REGALO: "Regalos",
    DEVOLUCION: "Devoluciones",
    AJUSTE: "Ajustes",
    MERMA: "Mermas",
  };

  return (
    <div className="space-y-2.5">
      {entries.map(([type, units]) => {
        const pct = Math.max(3, (units / maxUnits) * 100);
        return (
          <div key={type} className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[#2A1B12]">
                {labels[type] || type}
              </span>
              <span className="font-mono font-semibold text-[#143326]">
                {units} bolsas ({formatKg(units * 0.25)})
              </span>
            </div>
            <div className="h-2 bg-[#F3ECE1] rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  type === "VENTA"
                    ? "bg-[#9E2A2B]"
                    : type === "ENTREGA_SOCIO" || type === "ASIGNACION_SOCIO"
                      ? "bg-[#2D6A4F]"
                      : "bg-[#143326]"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
