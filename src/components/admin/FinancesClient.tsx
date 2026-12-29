"use client";

import React, { useEffect, useState, useCallback } from "react";
import { formatCLP } from "@/lib/money";
import type { FinancialOverviewDTO } from "@/lib/services/finances";
import { Download } from "lucide-react";

export default function FinancesClient() {
  const [data, setData] = useState<FinancialOverviewDTO | null>(null);
  const [lots, setLots] = useState<Array<{ id: string; lotCode: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Lot Cost Form
  const [costLotId, setCostLotId] = useState("");
  const [costCategory, setCostCategory] = useState("COMPRA_CAFE");
  const [costDesc, setCostDesc] = useState("");
  const [costAmount, setCostAmount] = useState("");
  const [costMode, setCostMode] = useState<"NET" | "GROSS">("GROSS");
  const [costDocRef, setCostDocRef] = useState("");

  // Operational Expense Form
  const [expCategory, setExpCategory] = useState("LOGISTICA_DESPACHO");
  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expMode, setExpMode] = useState<"NET" | "GROSS">("GROSS");
  const [expDocRef, setExpDocRef] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [finRes, invRes] = await Promise.all([
        fetch("/api/admin/finances", { cache: "no-store" }),
        fetch("/api/admin/inventory", { cache: "no-store" }),
      ]);
      if (finRes.ok) setData(await finRes.json());
      if (invRes.ok) {
        const inv = await invRes.json();
        setLots(inv.lots || []);
        if (!costLotId && inv.lots?.[0]) {
          setCostLotId(inv.lots[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [costLotId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleLotCost = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await fetch("/api/admin/finances/lot-costs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lotId: costLotId,
          category: costCategory,
          description: costDesc,
          amountClp: Number(costAmount),
          amountMode: costMode,
          isPreliminary: false,
          documentRef: costDocRef || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando costo.");
      setMsg({
        type: "ok",
        text: `Costo de lote registrado: Neto ${formatCLP(json.net)} + IVA ${formatCLP(json.iva)} = Bruto ${formatCLP(json.gross)}.`,
      });
      setCostDesc("");
      setCostAmount("");
      setCostDocRef("");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  const handleExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await fetch("/api/admin/finances/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: expCategory,
          description: expDesc,
          amountClp: Number(expAmount),
          amountMode: expMode,
          documentRef: expDocRef || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando gasto.");
      setMsg({
        type: "ok",
        text: `Gasto operacional registrado: Neto ${formatCLP(json.net)} + IVA ${formatCLP(json.iva)} = Bruto ${formatCLP(json.gross)}.`,
      });
      setExpDesc("");
      setExpAmount("");
      setExpDocRef("");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  if (loading && !data) {
    return (
      <div className="py-16 text-center text-sm text-[#6E5D4F]">
        Cargando estado financiero...
      </div>
    );
  }
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold">
            Control Financiero y Rentabilidad (Solo ADMIN)
          </p>
          <h1 className="text-2xl font-bold text-[#143326]">
            Costos, IVA, Márgenes y Flujo de Caja
          </h1>
        </div>
        <a
          href="/api/admin/reports/export?type=profitability&format=xlsx"
          className="inline-flex items-center gap-1.5 bg-[#FFFDF9] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#143326] text-xs font-semibold px-3.5 py-2 rounded-lg"
        >
          <Download className="w-3.5 h-3.5" />
          Exportar Rentabilidad Excel
        </a>
      </div>

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold border ${
            msg.type === "ok"
              ? "bg-[#1E4D38]/10 border-[#1E4D38]/30 text-[#143326]"
              : "bg-[#9E2A2B]/10 border-[#9E2A2B]/30 text-[#9E2A2B]"
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Preliminary Cost Disclaimer Banner */}
      {data.investment.usingPreliminaryEstimates && (
        <div className="bg-[#EFE4D2] border border-[#D8C3A5] rounded-xl p-4 text-xs text-[#143326]">
          <strong>Costos de adquisición preliminares:</strong> Actualmente se
          utiliza el rango estimado del primer lote (
          <span className="font-mono font-bold">
            {formatCLP(data.investment.preliminaryRangeMinClp)} a{" "}
            {formatCLP(data.investment.preliminaryRangeMaxClp)}
          </span>
          , equivalente a{" "}
          <span className="font-mono font-bold">
            {formatCLP(data.investment.unitCostRangeMinClp)} -{" "}
            {formatCLP(data.investment.unitCostRangeMaxClp)}/bolsa
          </span>
          ). Registra los documentos reales de importación abajo para reemplazar
          la estimación por costos contables definitivos.
        </div>
      )}

      {/* Top Financial KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <FinCard
          label="Inversión / Costo Adquisición"
          value={formatCLP(data.investment.effectiveInventoryAcquisitionCostClp)}
          sub={`Costo unitario: ${formatCLP(data.investment.effectiveUnitCostClp)} / 250g`}
          tone="forest"
        />
        <FinCard
          label="Ingresos Reconocidos (Bruto)"
          value={formatCLP(data.revenue.recognizedGrossClp)}
          sub={`Neto: ${formatCLP(data.revenue.recognizedNetClp)} · IVA: ${formatCLP(data.revenue.recognizedIvaClp)}`}
        />
        <FinCard
          label="Margen Bruto Estimado"
          value={formatCLP(data.marginsAndProfit.grossMarginClp)}
          sub={`${data.marginsAndProfit.grossMarginPercent}% · COGS: ${formatCLP(data.marginsAndProfit.estimatedCogsClp)}`}
        />
        <FinCard
          label="Utilidad Operacional"
          value={formatCLP(data.marginsAndProfit.operatingProfitClp)}
          sub={`Gastos operacionales: ${formatCLP(data.marginsAndProfit.operationalExpensesGrossClp)}`}
          tone={data.marginsAndProfit.operatingProfitClp < 0 ? "cherry" : undefined}
        />
      </div>

      {/* Second Row: Cash, Receivables, Settlements, IVA */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <FinCard
          label="Caja Recaudada Efectiva"
          value={formatCLP(data.receivablesAndSettlements.totalCashCollectedClp)}
          sub="Ventas pagadas directas + rendiciones confirmadas"
        />
        <FinCard
          label="Cuentas por Cobrar Directas"
          value={formatCLP(data.receivablesAndSettlements.directAccountsReceivableClp)}
          sub="Ventas confirmadas B2C/B2B por cobrar"
        />
        <FinCard
          label="Rendiciones Pendientes Socios"
          value={formatCLP(data.receivablesAndSettlements.partnerPendingSettlementClp)}
          sub={`Recaudado socios: ${formatCLP(data.receivablesAndSettlements.partnerCollectedClp)}`}
          tone={
            data.receivablesAndSettlements.partnerPendingSettlementClp > 0
              ? "cherry"
              : undefined
          }
        />
        <FinCard
          label="Balance IVA Estimado"
          value={formatCLP(data.marginsAndProfit.ivaBalancePayableClp)}
          sub={`IVA Débito ${formatCLP(data.revenue.recognizedIvaClp)} vs Crédito ${formatCLP(data.investment.registeredLotCostsIvaClp + data.marginsAndProfit.operationalExpensesIvaClp)}`}
        />
      </div>

      {/* Channel Profitability */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold text-[#143326]">
          Rentabilidad por Canal
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                <th className="py-2 pr-3">Canal</th>
                <th className="py-2 pr-3 text-right">Ventas</th>
                <th className="py-2 pr-3 text-right">Bolsas</th>
                <th className="py-2 pr-3 text-right">Bruto CLP</th>
                <th className="py-2 pr-3 text-right">Neto CLP</th>
                <th className="py-2 pr-3 text-right">COGS CLP</th>
                <th className="py-2 pr-3 text-right">Margen CLP</th>
                <th className="py-2 text-right">Margen %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD3C3]/60">
              {data.channelProfitability.map((c) => (
                <tr key={c.channelCode}>
                  <td className="py-2.5 pr-3 font-semibold text-[#143326]">
                    {c.channelName}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">{c.salesCount}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{c.unitsSold}</td>
                  <td className="py-2.5 pr-3 text-right font-mono font-bold">
                    {formatCLP(c.revenueGrossClp)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-[#4A3F35]">
                    {formatCLP(c.revenueNetClp)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-[#6E5D4F]">
                    {formatCLP(c.cogsClp)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#1E4D38]">
                    {formatCLP(c.grossMarginClp)}
                  </td>
                  <td className="py-2.5 text-right font-mono text-[#9E2A2B] font-semibold">
                    {c.grossMarginPercent}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Register Real Lot Costs + Operational Expenses */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Registrar Costo Real / Importación de Lote
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Desglosa automáticamente Neto, IVA (19%) y Bruto actualizando el
              costo real del lote.
            </p>
          </div>
          <form onSubmit={handleLotCost} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Lote</label>
                <select
                  value={costLotId}
                  onChange={(e) => setCostLotId(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  {lots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.lotCode}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Categoría</label>
                <select
                  value={costCategory}
                  onChange={(e) => setCostCategory(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="COMPRA_CAFE">Compra café origen</option>
                  <option value="FLETE_INTERNACIONAL">Flete internacional</option>
                  <option value="ADUANA_ARANCEL">Aduana y aranceles</option>
                  <option value="IVA_IMPORTACION">IVA de importación</option>
                  <option value="TRANSPORTE_LOCAL">Transporte local</option>
                  <option value="EMPAQUE">Empaque / Bolsas</option>
                  <option value="TUESTE">Servicio de tueste</option>
                  <option value="OTRO_COSTO_LOTE">Otro costo de lote</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Descripción *</label>
              <input
                required
                value={costDesc}
                onChange={(e) => setCostDesc(e.target.value)}
                placeholder="Ej: Factura importación DIN #4421"
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Monto CLP *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={costAmount}
                  onChange={(e) => setCostAmount(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Tipo monto</label>
                <select
                  value={costMode}
                  onChange={(e) => setCostMode(e.target.value as "NET" | "GROSS")}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="GROSS">Bruto (IVA incl.)</option>
                  <option value="NET">Neto (+19% IVA)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Documento</label>
                <input
                  value={costDocRef}
                  onChange={(e) => setCostDocRef(e.target.value)}
                  placeholder="Factura / DIN"
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] font-semibold text-xs py-2.5 rounded-lg"
            >
              Registrar Costo Real de Lote
            </button>
          </form>
        </section>

        <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Registrar Gasto Operacional
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Desembolsos operativos separados del costo directo del inventario.
            </p>
          </div>
          <form onSubmit={handleExpense} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Categoría</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
              >
                <option value="LOGISTICA_DESPACHO">Logística y despachos</option>
                <option value="MARKETING">Marketing y publicidad</option>
                <option value="EMPAQUE_ENVIO">Empaque de envío</option>
                <option value="PLATAFORMA_TI">Plataforma TI / Dominio</option>
                <option value="ADMINISTRACION">Administración / Contabilidad</option>
                <option value="COMISIONES">Comisiones</option>
                <option value="OTRO">Otro</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Descripción *</label>
              <input
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Ej: Despachos Pantera Courier semana 1"
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Monto CLP *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Tipo monto</label>
                <select
                  value={expMode}
                  onChange={(e) => setExpMode(e.target.value as "NET" | "GROSS")}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="GROSS">Bruto (IVA incl.)</option>
                  <option value="NET">Neto (+19% IVA)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Documento</label>
                <input
                  value={expDocRef}
                  onChange={(e) => setExpDocRef(e.target.value)}
                  placeholder="Boleta / Factura"
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full bg-[#9E2A2B] hover:bg-[#7D2021] text-white font-semibold text-xs py-2.5 rounded-lg"
            >
              Registrar Gasto Operacional
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

function FinCard({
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
      className={`rounded-xl p-4 border ${
        tone === "forest"
          ? "bg-[#143326] text-[#FAF6F0] border-[#1E4D38]"
          : tone === "cherry"
            ? "bg-[#FFFDF9] border-[#9E2A2B]/40"
            : "bg-[#FFFDF9] border-[#DFD3C3]"
      }`}
    >
      <span
        className={`text-[11px] block mb-1 ${
          tone === "forest" ? "text-[#D5CBB8]" : "text-[#6E5D4F]"
        }`}
      >
        {label}
      </span>
      <span
        className={`font-mono text-lg font-bold block ${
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
        className={`text-[11px] block mt-1 ${
          tone === "forest" ? "text-[#A9BFA8]" : "text-[#6E5D4F]"
        }`}
      >
        {sub}
      </span>
    </div>
  );
}
