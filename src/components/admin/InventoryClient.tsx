"use client";

import React, { useEffect, useState, useCallback } from "react";
import { formatCLP, formatKg } from "@/lib/money";
import type { InventorySummaryDTO, InventoryMovementRecord } from "@/lib/services/inventory";
import { CheckCircle2, AlertTriangle, Plus, Download } from "lucide-react";

export default function InventoryClient({ userRole }: { userRole: string }) {
  const [summary, setSummary] = useState<InventorySummaryDTO | null>(null);
  const [movements, setMovements] = useState<InventoryMovementRecord[]>([]);
  const [filterType, setFilterType] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Movement form state (ADMIN only)
  const [movType, setMovType] = useState("AJUSTE");
  const [movQty, setMovQty] = useState("1");
  const [movFrom, setMovFrom] = useState("BODEGA_CENTRAL");
  const [movTo, setMovTo] = useState("MUESTRAS_Y_REGALOS");
  const [movReason, setMovReason] = useState("");
  const [movObs, setMovObs] = useState("");
  const [submittingMov, setSubmittingMov] = useState(false);

  // New Lot form state (ADMIN only)
  const [showLotForm, setShowLotForm] = useState(false);
  const [lotCode, setLotCode] = useState("");
  const [lotUnits, setLotUnits] = useState("800");
  const [lotCostMin, setLotCostMin] = useState("");
  const [lotCostMax, setLotCostMax] = useState("");
  const [lotNotes, setLotNotes] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const movParams = new URLSearchParams();
      if (filterType) movParams.set("type", filterType);
      const [sumRes, movRes] = await Promise.all([
        fetch("/api/admin/inventory", { cache: "no-store" }),
        fetch(`/api/admin/inventory/movements?${movParams.toString()}`, {
          cache: "no-store",
        }),
      ]);
      const sumJson = await sumRes.json();
      const movJson = await movRes.json();
      if (sumRes.ok) setSummary(sumJson);
      if (movRes.ok) setMovements(movJson.movements || []);
    } finally {
      setLoading(false);
    }
  }, [filterType]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadAll();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingMov(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/inventory/movements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          movementType: movType,
          quantityUnits: Number(movQty),
          fromLocationCode: movFrom === "NONE" ? null : movFrom,
          toLocationCode: movTo === "NONE" ? null : movTo,
          reason: movReason,
          observations: movObs || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando movimiento.");
      setMessage({
        type: "ok",
        text: `Movimiento ${json.movementCode} registrado (${json.quantityUnits} bolsas · ${formatKg(json.weightKg)}).`,
      });
      setMovReason("");
      setMovObs("");
      await loadAll();
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setSubmittingMov(false);
    }
  };

  const handleCreateLot = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    try {
      const res = await fetch("/api/admin/inventory/lots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lotCode,
          quantityUnits: Number(lotUnits),
          estimatedTotalCostMinClp: lotCostMin ? Number(lotCostMin) : null,
          estimatedTotalCostMaxClp: lotCostMax ? Number(lotCostMax) : null,
          notes: lotNotes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error recepcionando lote.");
      setMessage({
        type: "ok",
        text: `Lote ${json.lotCode} recepcionado (${json.units} bolsas · ${formatKg(json.weightKg)}).`,
      });
      setLotCode("");
      setLotNotes("");
      setShowLotForm(false);
      await loadAll();
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold">
            Trazabilidad Multiubicación
          </p>
          <h1 className="text-2xl font-bold text-[#143326]">
            Inventario, Lotes y Ledger de Movimientos
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/admin/reports/export?type=inventory&format=xlsx"
            className="inline-flex items-center gap-1.5 bg-[#FFFDF9] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#143326] text-xs font-semibold px-3.5 py-2 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Stock Excel
          </a>
          {userRole === "ADMIN" && (
            <button
              type="button"
              onClick={() => setShowLotForm(!showLotForm)}
              className="inline-flex items-center gap-1.5 bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] text-xs font-semibold px-3.5 py-2 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Recepcionar Nuevo Lote
            </button>
          )}
        </div>
      </div>

      {message && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold border ${
            message.type === "ok"
              ? "bg-[#1E4D38]/10 border-[#1E4D38]/30 text-[#143326]"
              : "bg-[#9E2A2B]/10 border-[#9E2A2B]/30 text-[#9E2A2B]"
          }`}
        >
          {message.text}
        </div>
      )}

      {showLotForm && userRole === "ADMIN" && (
        <form
          onSubmit={handleCreateLot}
          className="bg-[#FFFDF9] border border-[#143326]/40 rounded-2xl p-5 space-y-4 shadow-xs"
        >
          <h2 className="text-base font-bold text-[#143326]">
            Recepcionar Nuevo Lote en Bodega Central
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Código de Lote *
              </label>
              <input
                required
                value={lotCode}
                onChange={(e) => setLotCode(e.target.value)}
                placeholder="Ej: LOTE-2026-002"
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Cantidad (bolsas 250g) *
              </label>
              <input
                type="number"
                min={1}
                required
                value={lotUnits}
                onChange={(e) => setLotUnits(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
              />
              <span className="text-[11px] text-[#6E5D4F] font-mono">
                Equivale a {formatKg(Number(lotUnits || 0) * 0.25)}
              </span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Costo Est. Mín CLP (opcional)
              </label>
              <input
                type="number"
                min={0}
                value={lotCostMin}
                onChange={(e) => setLotCostMin(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Costo Est. Máx CLP (opcional)
              </label>
              <input
                type="number"
                min={0}
                value={lotCostMax}
                onChange={(e) => setLotCostMax(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
              Observaciones de recepción
            </label>
            <input
              value={lotNotes}
              onChange={(e) => setLotNotes(e.target.value)}
              placeholder="Notas verificadas del lote (sin inventar fecha de tueste si no consta)"
              className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="bg-[#9E2A2B] hover:bg-[#7D2021] text-white text-xs font-semibold px-4 py-2 rounded-lg"
            >
              Confirmar Recepción
            </button>
            <button
              type="button"
              onClick={() => setShowLotForm(false)}
              className="bg-[#F3ECE1] text-[#143326] text-xs font-semibold px-4 py-2 rounded-lg"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* Multi-location Balances & Reconciliation */}
      {summary && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#143326]">
                Stock por Ubicación
              </h2>
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                  summary.reconciliation.isReconciled
                    ? "bg-[#1E4D38]/10 text-[#143326]"
                    : "bg-[#9E2A2B]/15 text-[#9E2A2B]"
                }`}
              >
                {summary.reconciliation.isReconciled ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                {summary.reconciliation.isReconciled
                  ? "Conciliado 100%"
                  : "Revisar diferencias"}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#DFD3C3] text-left text-[#6E5D4F] font-mono uppercase text-[10px]">
                    <th className="py-2 pr-3">Ubicación</th>
                    <th className="py-2 pr-3">Tipo</th>
                    <th className="py-2 pr-3 text-right">Bolsas (250g)</th>
                    <th className="py-2 text-right">Peso</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFD3C3]/60">
                  {summary.locations.map((loc) => (
                    <tr key={loc.locationId}>
                      <td className="py-2.5 pr-3 max-w-[240px]">
                        <span className="font-semibold text-[#143326] block leading-snug">
                          {loc.name}
                        </span>
                        <span className="font-mono text-[10px] text-[#6E5D4F] break-all block">
                          {loc.code}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[10px] text-[#4A3F35]">
                        {loc.locationType}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#2A1B12] whitespace-nowrap">
                        {loc.units}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#143326] whitespace-nowrap">
                        {formatKg(loc.weightKg)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Manual / Compensatory Movement Form (ADMIN) */}
          <section className="lg:col-span-5 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#143326]">
                Registrar Movimiento o Ajuste
              </h2>
              <p className="text-xs text-[#6E5D4F]">
                Los movimientos históricos son inmutables. Las correcciones se
                registran mediante movimientos compensatorios.
              </p>
            </div>

            {userRole === "ADMIN" ? (
              <form onSubmit={handleRecordMovement} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                      Tipo de movimiento
                    </label>
                    <select
                      value={movType}
                      onChange={(e) => setMovType(e.target.value)}
                      className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                    >
                      <option value="AJUSTE">Ajuste de inventario</option>
                      <option value="REGALO">Regalo</option>
                      <option value="MERMA">Merma</option>
                      <option value="MUESTRA_COMERCIAL">Muestra comercial</option>
                      <option value="DEVOLUCION">Devolución</option>
                      <option value="RECEPCION">Recepción adicional</option>
                      <option value="RESERVA">Reserva manual</option>
                      <option value="LIBERACION_RESERVA">Liberación reserva</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                      Bolsas (250g)
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={movQty}
                      onChange={(e) => setMovQty(e.target.value)}
                      className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                      Origen
                    </label>
                    <select
                      value={movFrom}
                      onChange={(e) => setMovFrom(e.target.value)}
                      className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                    >
                      <option value="NONE">Externo (Entrada)</option>
                      {summary.locations.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.name} ({l.units}u)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                      Destino
                    </label>
                    <select
                      value={movTo}
                      onChange={(e) => setMovTo(e.target.value)}
                      className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                    >
                      {summary.locations.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Motivo *
                  </label>
                  <input
                    required
                    value={movReason}
                    onChange={(e) => setMovReason(e.target.value)}
                    placeholder="Ej: Compensación por conteo físico / Regalo evento"
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Observaciones
                  </label>
                  <textarea
                    rows={2}
                    value={movObs}
                    onChange={(e) => setMovObs(e.target.value)}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingMov}
                  className="w-full bg-[#9E2A2B] hover:bg-[#7D2021] text-white font-semibold text-xs py-2.5 rounded-lg disabled:opacity-50"
                >
                  {submittingMov
                    ? "Registrando movimiento..."
                    : `Registrar Movimiento (${formatKg(Number(movQty || 0) * 0.25)})`}
                </button>
              </form>
            ) : (
              <p className="text-xs text-[#6E5D4F] bg-[#F3ECE1] rounded-lg p-3">
                Solo el rol Administrador puede ejecutar ajustes directos o
                mermas de inventario.
              </p>
            )}
          </section>
        </div>
      )}

      {/* Lots Table */}
      {summary && (
        <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-bold text-[#143326]">Lotes Registrados</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#DFD3C3] text-left text-[#6E5D4F] font-mono uppercase text-[10px]">
                  <th className="py-2 pr-3">Lote</th>
                  <th className="py-2 pr-3 text-right">Inicial</th>
                  <th className="py-2 pr-3 text-right">Bodega</th>
                  <th className="py-2 pr-3 text-right">Socios</th>
                  <th className="py-2 pr-3 text-right">Vendido</th>
                  <th className="py-2 pr-3">Costo Ref. / Real</th>
                  <th className="py-2">Fecha Tueste</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFD3C3]/60">
                {summary.lots.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold text-[#143326]">
                      {l.lotCode}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {l.initialUnits} u ({formatKg(l.initialWeightKg)})
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold">
                      {l.warehouseUnits} u
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {l.partnersUnits} u
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#9E2A2B]">
                      {l.soldUnits} u
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {l.costIsPreliminary ? (
                        <span className="text-[#6E5D4F]">
                          Est. {formatCLP(l.estimatedTotalCostMinClp)} -{" "}
                          {formatCLP(l.estimatedTotalCostMaxClp)} (preliminar)
                        </span>
                      ) : (
                        <span className="text-[#143326] font-semibold">
                          {formatCLP(l.actualTotalCostGrossClp)} (real)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 font-mono text-[#6E5D4F]">
                      {l.roastDate || "No informada"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Immutable Movements History */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Historial Inmutable de Movimientos
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Registro auditable completo ({movements.length} movimientos mostrados)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-1.5 text-xs"
            >
              <option value="">Todos los tipos</option>
              <option value="RECEPCION">Recepción</option>
              <option value="ENTREGA_SOCIO">Entrega a socio</option>
              <option value="ASIGNACION_SOCIO">Asignación socio</option>
              <option value="VENTA">Venta</option>
              <option value="RESERVA">Reserva</option>
              <option value="LIBERACION_RESERVA">Liberación reserva</option>
              <option value="MUESTRA_COMERCIAL">Muestra comercial</option>
              <option value="DEVOLUCION">Devolución</option>
              <option value="REGALO">Regalo</option>
              <option value="AJUSTE">Ajuste</option>
              <option value="MERMA">Merma</option>
            </select>
            <a
              href="/api/admin/reports/export?type=movements&format=csv"
              className="inline-flex items-center gap-1 bg-[#F3ECE1] hover:bg-[#EFE4D2] border border-[#DFD3C3] text-[#143326] text-xs font-semibold px-3 py-1.5 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </a>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#DFD3C3] text-left text-[#6E5D4F] font-mono uppercase text-[10px]">
                <th className="py-2 pr-3">Código / Fecha</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3 text-right">Cant.</th>
                <th className="py-2 pr-3">Origen → Destino</th>
                <th className="py-2 pr-3">Motivo</th>
                <th className="py-2">Responsable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD3C3]/60">
              {loading && movements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#6E5D4F]">
                    Cargando movimientos...
                  </td>
                </tr>
              ) : (
                movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3">
                      <span className="font-mono font-semibold text-[#143326] block">
                        {m.movementCode}
                      </span>
                      <span className="font-mono text-[10px] text-[#6E5D4F]">
                        {new Date(m.movementDate).toLocaleString("es-CL")}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#F3ECE1] text-[#143326] border border-[#DFD3C3]">
                        {m.movementType}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#2A1B12] whitespace-nowrap">
                      {m.quantityUnits} u ({formatKg(m.weightKg)})
                    </td>
                    <td className="py-2.5 pr-3 text-[#4A3F35]">
                      {m.fromLocationName || "Externo"} →{" "}
                      <strong className="text-[#143326]">
                        {m.toLocationName || "-"}
                      </strong>
                    </td>
                    <td className="py-2.5 pr-3 text-[#4A3F35] max-w-xs">
                      <span className="block">{m.reason}</span>
                      {m.observations && (
                        <span className="text-[11px] text-[#6E5D4F] block">
                          {m.observations}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-[#4A3F35]">
                      {m.responsibleUserName || "Sistema"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
