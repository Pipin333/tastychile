"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { formatCLP, formatKg } from "@/lib/money";
import {
  InventoryRotationChart,
  SalesByChannelChart,
  SalesEvolutionChart,
  StockDistributionChart,
} from "./AdminCharts";
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ArrowRight,
  Tag,
} from "lucide-react";

type Period = "day" | "week" | "month" | "all" | "custom";

interface DashboardResponse {
  scope: "GLOBAL" | "PARTNER";
  pricing: {
    regularPriceClp: number;
    promoPriceClp: number | null;
    effectivePriceClp: number;
    isPromoEffective: boolean;
  };
  partnerDetail?: {
    partner: {
      id: string;
      name: string;
      receivedUnits: number;
      receivedKg: number;
      soldUnits: number;
      soldKg: number;
      availableUnits: number;
      availableKg: number;
      sharedPoolUnits: number;
      sharedPoolKg: number;
      collectedClp: number;
      settledClp: number;
      pendingSettlementClp: number;
    };
    sales: Array<{
      id: string;
      operationNumber: string;
      customerName: string;
      units: number;
      totalClp: number;
      status: string;
      saleDate: string;
    }>;
  } | null;
  kpis?: {
    physicalTotalUnits: number;
    physicalTotalKg: number;
    warehouseUnits: number;
    warehouseKg: number;
    partnersConsignmentUnits: number;
    partnersConsignmentKg: number;
    reservedUnits: number;
    reservedKg: number;
    soldUnits: number;
    soldKg: number;
    reconciled: boolean;
    pendingOrdersCount: number;
    pendingOrdersClp: number;
    accumulatedRevenueClp: number | null;
    inventoryCostClp: number | null;
    inventoryCostPreliminary: boolean;
    inventoryCostRangeClp: { min: number; max: number } | null;
    estimatedMarginClp: number | null;
    estimatedMarginPercent: number | null;
    pendingSettlementsClp: number | null;
  };
  charts?: {
    salesEvolution: Array<{
      date: string;
      salesCount: number;
      unitsSold: number;
      revenueGrossClp: number;
      revenueNetClp: number;
      revenueIvaClp: number;
    }>;
    salesByChannel: Array<{
      channelCode: string;
      channelName: string;
      salesCount: number;
      unitsSold: number;
      revenueClp: number;
    }>;
    inventoryRotation: Array<{
      date: string;
      movementType: string;
      units: number;
    }>;
    stockDistribution: Array<{
      label: string;
      units: number;
      weightKg: number;
      color: string;
    }>;
  };
}

export default function DashboardClient() {
  const [period, setPeriod] = useState<Period>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period });
      if (period === "custom") {
        if (customFrom) params.set("from", new Date(customFrom).toISOString());
        if (customTo) params.set("to", new Date(customTo + "T23:59:59").toISOString());
      }
      const res = await fetch(`/api/admin/dashboard?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error cargando indicadores.");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado.");
    } finally {
      setLoading(false);
    }
  }, [period, customFrom, customTo]);

  useEffect(() => {
    if (period !== "custom") {
      let cancelled = false;
      Promise.resolve().then(() => {
        if (!cancelled) void loadData();
      });
      return () => {
        cancelled = true;
      };
    }
  }, [period, loadData]);

  if (loading && !data) {
    return (
      <div className="py-20 text-center text-sm text-[#6E5D4F]">
        Cargando panel operacional de Selva Alta...
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-[#FFFDF9] border border-[#9E2A2B] rounded-xl p-6 text-sm text-[#9E2A2B]">
        {error}
      </div>
    );
  }

  if (!data) return null;

  // Dedicated Partner Dashboard (SOCIO role: zero global finances, zero other partners' data)
  if (data.scope === "PARTNER") {
    const p = data.partnerDetail?.partner;
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold">
              Portal de Socio Comercializador
            </p>
            <h1 className="text-2xl font-bold text-[#143326]">
              Resumen de {p?.name || "Mi Cuenta"}
            </h1>
          </div>
          <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl px-4 py-2.5 flex items-center gap-3">
            <Tag className="w-4 h-4 text-[#9E2A2B]" />
            <div className="text-xs">
              <span className="text-[#6E5D4F] block">Precio único vigente (250g)</span>
              <span className="font-mono font-bold text-[#143326] text-sm">
                {formatCLP(data.pricing.effectivePriceClp)}
                {data.pricing.isPromoEffective && (
                  <span className="text-[#6E5D4F] line-through ml-2 font-normal text-xs">
                    {formatCLP(data.pricing.regularPriceClp)}
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        {p ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KpiCard
                label="Stock Disponible Propio"
                value={`${p.availableUnits} bolsas`}
                sub={`${formatKg(p.availableKg)}${p.sharedPoolUnits > 0 ? ` · + ${p.sharedPoolUnits} en entrega conjunta` : ""}`}
                tone="forest"
              />
              <KpiCard
                label="Unidades Vendidas"
                value={`${p.soldUnits} bolsas`}
                sub={formatKg(p.soldKg)}
              />
              <KpiCard
                label="Dinero Recaudado"
                value={formatCLP(p.collectedClp)}
                sub={`Rendido: ${formatCLP(p.settledClp)}`}
              />
              <KpiCard
                label="Saldo Pendiente de Rendición"
                value={formatCLP(p.pendingSettlementClp)}
                sub="Calculado según precio centralizado"
                tone={p.pendingSettlementClp > 0 ? "cherry" : "forest"}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Link
                href="/admin/ventas"
                className="bg-[#9E2A2B] hover:bg-[#7D2021] text-white rounded-xl p-5 flex items-center justify-between transition-colors shadow-sm"
              >
                <div>
                  <span className="font-bold block">Registrar una venta propia</span>
                  <span className="text-xs text-white/85">
                    Descuenta de tu consignación con precio oficial vigente
                  </span>
                </div>
                <ArrowRight className="w-5 h-5" />
              </Link>
              <Link
                href="/admin/socios"
                className="bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] rounded-xl p-5 flex items-center justify-between transition-colors shadow-sm"
              >
                <div>
                  <span className="font-bold block">Ver mis consignaciones y rendiciones</span>
                  <span className="text-xs text-[#D5CBB8]">
                    Consulta tu historial completo y registra pagos rendidos
                  </span>
                </div>
                <ArrowRight className="w-5 h-5" />
              </Link>
            </div>
          </>
        ) : (
          <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl p-6 text-sm text-[#4A3F35]">
            Tu cuenta de socio aún no tiene una ficha vinculada. Contacta a
            administración.
          </div>
        )}
      </div>
    );
  }

  const k = data.kpis!;
  const c = data.charts!;

  return (
    <div className="space-y-6">
      {/* Header + Period Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold">
            Centro de Control · Selva Alta Roasters
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#143326]">
            Dashboard Operacional y Comercial
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "day", label: "Día" },
              { id: "week", label: "Semana" },
              { id: "month", label: "Mes" },
              { id: "all", label: "Acumulado" },
              { id: "custom", label: "Personalizado" },
            ] as Array<{ id: Period; label: string }>
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setPeriod(btn.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                period === btn.id
                  ? "bg-[#143326] text-[#FAF6F0] border-[#143326]"
                  : "bg-[#FFFDF9] text-[#4A3F35] border-[#DFD3C3] hover:bg-[#F3ECE1]"
              }`}
            >
              {btn.label}
            </button>
          ))}

          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F3ECE1] hover:bg-[#EFE4D2] text-[#143326] border border-[#DFD3C3]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
      </div>

      {period === "custom" && (
        <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl p-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#143326] mb-1">
              Desde
            </label>
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#143326] mb-1">
              Hasta
            </label>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={loadData}
            className="bg-[#9E2A2B] hover:bg-[#7D2021] text-white text-xs font-semibold px-4 py-2 rounded-lg"
          >
            Aplicar rango
          </button>
        </div>
      )}

      {/* Status Bar: Reconciliation + Centralized Active Price */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {k.reconciled ? (
              <CheckCircle2 className="w-5 h-5 text-[#1E4D38] flex-shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-[#9E2A2B] flex-shrink-0" />
            )}
            <div>
              <p className="text-xs font-bold text-[#143326]">
                {k.reconciled
                  ? "Inventario conciliado con ledger inmutable"
                  : "Diferencia detectada en conciliación"}
              </p>
              <p className="text-[11px] text-[#6E5D4F]">
                Suma física multiubicación verificada contra movimientos históricos
              </p>
            </div>
          </div>
          <Link
            href="/admin/inventario"
            className="text-xs font-semibold text-[#9E2A2B] hover:underline whitespace-nowrap"
          >
            Ver ledger
          </Link>
        </div>

        <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#6E5D4F]">
              Política de Precio Único (250g)
            </p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="font-mono text-lg font-bold text-[#143326]">
                {formatCLP(data.pricing.effectivePriceClp)}
              </span>
              {data.pricing.isPromoEffective && (
                <>
                  <span className="font-mono text-xs text-[#6E5D4F] line-through">
                    {formatCLP(data.pricing.regularPriceClp)}
                  </span>
                  <span className="font-mono text-[10px] font-bold bg-[#9E2A2B] text-white px-2 py-0.5 rounded">
                    PROMO ACTIVA
                  </span>
                </>
              )}
            </div>
          </div>
          <Link
            href="/admin/precios"
            className="text-xs font-semibold text-[#143326] hover:text-[#9E2A2B] underline"
          >
            Administrar
          </Link>
        </div>
      </div>

      {/* Inventory KPIs (5 cards) */}
      <div>
        <h2 className="font-mono text-xs uppercase tracking-widest text-[#1E4D38] font-semibold mb-3">
          Indicadores de Inventario Físico y Multiubicación
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <KpiCard
            label="Inventario Físico Total"
            value={formatKg(k.physicalTotalKg)}
            sub={`${k.physicalTotalUnits} bolsas de 250g`}
            tone="forest"
          />
          <KpiCard
            label="En Bodega Central"
            value={formatKg(k.warehouseKg)}
            sub={`${k.warehouseUnits} bolsas vendibles`}
          />
          <KpiCard
            label="Entregado a Socios"
            value={formatKg(k.partnersConsignmentKg)}
            sub={`${k.partnersConsignmentUnits} bolsas en consignación`}
          />
          <KpiCard
            label="Inventario Reservado"
            value={formatKg(k.reservedKg)}
            sub={`${k.reservedUnits} bolsas en pedidos`}
          />
          <KpiCard
            label="Inventario Vendido"
            value={formatKg(k.soldKg)}
            sub={`${k.soldUnits} bolsas reconocidas`}
            tone="cherry"
          />
        </div>
      </div>

      {/* Commercial & Financial KPIs (5 cards) */}
      <div>
        <h2 className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold mb-3">
          Indicadores Comerciales y Financieros
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <KpiCard
            label="Ingresos Acumulados"
            value={
              k.accumulatedRevenueClp !== null
                ? formatCLP(k.accumulatedRevenueClp)
                : "Restringido"
            }
            sub="Solo ventas reconocidas"
            tone="forest"
          />
          <KpiCard
            label="Costo de Inventario"
            value={
              k.inventoryCostClp !== null
                ? formatCLP(k.inventoryCostClp)
                : "Restringido"
            }
            sub={
              k.inventoryCostPreliminary && k.inventoryCostRangeClp
                ? `Estimado: ${formatCLP(k.inventoryCostRangeClp.min)} - ${formatCLP(k.inventoryCostRangeClp.max)}`
                : "Costos reales registrados"
            }
          />
          <KpiCard
            label="Margen Comercial Est."
            value={
              k.estimatedMarginClp !== null
                ? formatCLP(k.estimatedMarginClp)
                : "Restringido"
            }
            sub={
              k.estimatedMarginPercent !== null
                ? `${k.estimatedMarginPercent}% margen bruto`
                : "Solo administración"
            }
          />
          <KpiCard
            label="Pedidos Pendientes"
            value={`${k.pendingOrdersCount}`}
            sub={`${formatCLP(k.pendingOrdersClp)} por confirmar`}
          />
          <KpiCard
            label="Rendiciones Pendientes"
            value={
              k.pendingSettlementsClp !== null
                ? formatCLP(k.pendingSettlementsClp)
                : "Restringido"
            }
            sub="Saldo por rendir de socios"
            tone={
              k.pendingSettlementsClp && k.pendingSettlementsClp > 0
                ? "cherry"
                : undefined
            }
          />
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard
          title="Evolución de Ventas e Ingresos por Período"
          subtitle="Comparación diaria entre ingreso bruto (IVA incluido) e ingreso neto"
        >
          <SalesEvolutionChart data={c.salesEvolution} />
        </ChartCard>

        <ChartCard
          title="Distribución del Stock"
          subtitle="Conciliación multiubicación de bolsas de 250g"
        >
          <StockDistributionChart data={c.stockDistribution} />
        </ChartCard>

        <ChartCard
          title="Ventas por Canal"
          subtitle="Ingresos y volumen de bolsas por canal comercial"
        >
          <SalesByChannelChart data={c.salesByChannel} />
        </ChartCard>

        <ChartCard
          title="Rotación y Movimientos de Inventario"
          subtitle="Volumen histórico acumulado por tipo de movimiento"
        >
          <InventoryRotationChart data={c.inventoryRotation} />
        </ChartCard>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "forest" | "cherry";
}) {
  return (
    <div
      className={`rounded-xl p-4 border shadow-xs flex flex-col justify-between ${
        tone === "forest"
          ? "bg-[#143326] text-[#FAF6F0] border-[#1E4D38]"
          : tone === "cherry"
            ? "bg-[#FFFDF9] text-[#2A1B12] border-[#9E2A2B]/40"
            : "bg-[#FFFDF9] text-[#2A1B12] border-[#DFD3C3]"
      }`}
    >
      <span
        className={`text-[11px] font-medium block mb-1.5 ${
          tone === "forest" ? "text-[#D5CBB8]" : "text-[#6E5D4F]"
        }`}
      >
        {label}
      </span>
      <span
        className={`font-mono text-lg sm:text-xl font-bold block ${
          tone === "forest"
            ? "text-[#FAF6F0]"
            : tone === "cherry"
              ? "text-[#9E2A2B]"
              : "text-[#143326]"
        }`}
      >
        {value}
      </span>
      <span
        className={`text-[11px] mt-1 block ${
          tone === "forest" ? "text-[#A9BFA8]" : "text-[#6E5D4F]"
        }`}
      >
        {sub}
      </span>
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 shadow-xs">
      <div className="mb-4">
        <h3 className="text-base font-bold text-[#143326]">{title}</h3>
        <p className="text-xs text-[#6E5D4F]">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}
