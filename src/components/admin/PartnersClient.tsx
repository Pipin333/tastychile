"use client";

import React, { useEffect, useState, useCallback } from "react";
import { formatCLP, formatKg } from "@/lib/money";
import type {
  PartnerCardDTO,
  ConsignmentRecordDTO,
  SettlementRecordDTO,
} from "@/lib/services/partners";
import { Download } from "lucide-react";

export default function PartnersClient({
  userRole,
  userPartnerId,
  canRegisterSettlements,
}: {
  userRole: string;
  userPartnerId: string | null;
  canRegisterSettlements: boolean;
}) {
  const [partners, setPartners] = useState<PartnerCardDTO[]>([]);
  const [jointConsignments, setJointConsignments] = useState<ConsignmentRecordDTO[]>([]);
  const [settlements, setSettlements] = useState<SettlementRecordDTO[]>([]);
  const [totalUnits, setTotalUnits] = useState(0);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Deliver consignment form (ADMIN)
  const [deliveryMode, setDeliveryMode] = useState<"individual" | "joint">("individual");
  const [deliveryPartnerId, setDeliveryPartnerId] = useState("");
  const [deliveryJointIds, setDeliveryJointIds] = useState<string[]>([]);
  const [deliveryUnits, setDeliveryUnits] = useState("12");
  const [deliveryReason, setDeliveryReason] = useState("Comercialización");
  const [deliveryObs, setDeliveryObs] = useState("");

  // Allocate joint consignment form (ADMIN)
  const [allocConsId, setAllocConsId] = useState("");
  const [allocPartnerId, setAllocPartnerId] = useState("");
  const [allocUnits, setAllocUnits] = useState("6");

  // Settlement form (ADMIN or authorized SOCIO)
  const [settPartnerId, setSettPartnerId] = useState(userPartnerId || "");
  const [settAmount, setSettAmount] = useState("");
  const [settMethod, setSettMethod] = useState<"TRANSFERENCIA" | "EFECTIVO" | "TARJETA" | "OTRO">("TRANSFERENCIA");
  const [settRef, setSettRef] = useState("");
  const [settNotes, setSettNotes] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, sRes] = await Promise.all([
        fetch("/api/admin/partners", { cache: "no-store" }),
        fetch("/api/admin/settlements", { cache: "no-store" }),
      ]);
      const pJson = await pRes.json();
      const sJson = await sRes.json();
      if (pRes.ok) {
        setPartners(pJson.partners || []);
        setJointConsignments(pJson.jointConsignments || []);
        setTotalUnits(pJson.totalConsignmentUnits || 0);
        if (!deliveryPartnerId && pJson.partners?.[0]) {
          setDeliveryPartnerId(pJson.partners[0].id);
          setAllocPartnerId(pJson.partners[0].id);
          if (!userPartnerId) setSettPartnerId(pJson.partners[0].id);
        }
        if (!allocConsId && pJson.jointConsignments?.[0]) {
          setAllocConsId(pJson.jointConsignments[0].id);
        }
      }
      if (sRes.ok) {
        setSettlements(sJson.settlements || []);
      }
    } finally {
      setLoading(false);
    }
  }, [allocConsId, deliveryPartnerId, userPartnerId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const payload =
        deliveryMode === "joint"
          ? {
              jointPartnerIds:
                deliveryJointIds.length > 0
                  ? deliveryJointIds
                  : partners.map((p) => p.id),
              quantityUnits: Number(deliveryUnits),
              reason: deliveryReason,
              observations: deliveryObs || null,
            }
          : {
              partnerId: deliveryPartnerId,
              quantityUnits: Number(deliveryUnits),
              reason: deliveryReason,
              observations: deliveryObs || null,
            };

      const res = await fetch("/api/admin/consignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando entrega.");
      setMsg({
        type: "ok",
        text: `Entrega ${json.consignmentCode} registrada (${json.quantityUnits} bolsas · ${formatKg(json.weightKg)}). No contabilizada como venta.`,
      });
      setDeliveryObs("");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await fetch("/api/admin/consignments/allocate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consignmentId: allocConsId,
          partnerId: allocPartnerId,
          quantityUnits: Number(allocUnits),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error asignando unidades.");
      setMsg({
        type: "ok",
        text: `Asignadas ${json.quantityUnits} bolsas (${formatKg(json.weightKg)}) a ${json.partnerName}.`,
      });
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  const handleSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await fetch("/api/admin/settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerId: userRole === "SOCIO" ? userPartnerId : settPartnerId,
          amountClp: Number(settAmount),
          paymentMethod: settMethod,
          referenceNumber: settRef || null,
          notes: settNotes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando rendición.");
      setMsg({
        type: "ok",
        text: `Rendición ${json.settlementCode} por ${formatCLP(json.amountClp)} registrada. Saldo pendiente actualizado: ${formatCLP(json.pendingSettlementClp)}.`,
      });
      setSettAmount("");
      setSettRef("");
      setSettNotes("");
      await loadData();
    } catch (err) {
      setMsg({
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
            Módulo de Consignación y Rendiciones
          </p>
          <h1 className="text-2xl font-bold text-[#143326]">
            Socios Comercializadores ({totalUnits} bolsas · {formatKg(totalUnits * 0.25)} en consignación)
          </h1>
        </div>
        <div className="flex gap-2">
          <a
            href="/api/admin/reports/export?type=partners_inventory&format=xlsx"
            className="inline-flex items-center gap-1.5 bg-[#FFFDF9] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#143326] text-xs font-semibold px-3.5 py-2 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Stock Socios Excel
          </a>
          <a
            href="/api/admin/reports/export?type=settlements&format=csv"
            className="inline-flex items-center gap-1.5 bg-[#FFFDF9] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#143326] text-xs font-semibold px-3.5 py-2 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Rendiciones CSV
          </a>
        </div>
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

      {/* Partner Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {loading && partners.length === 0 ? (
          <p className="text-sm text-[#6E5D4F]">Cargando fichas de socios...</p>
        ) : (
          partners.map((p) => (
            <article
              key={p.id}
              className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4 shadow-xs"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-bold text-[#143326]">{p.name}</h2>
                  <p className="text-xs text-[#6E5D4F]">
                    {p.email || "Sin correo"} {p.phone ? `· ${p.phone}` : ""}
                  </p>
                </div>
                <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded bg-[#F3ECE1] text-[#143326] border border-[#DFD3C3]">
                  {p.availableUnits} bolsas ({formatKg(p.availableKg)})
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg p-2.5">
                  <span className="text-[10px] text-[#6E5D4F] block">Recibido indiv.</span>
                  <span className="font-mono font-bold text-[#143326]">
                    {p.receivedUnits} u ({formatKg(p.receivedKg)})
                  </span>
                </div>
                <div className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg p-2.5">
                  <span className="text-[10px] text-[#6E5D4F] block">Vendido</span>
                  <span className="font-mono font-bold text-[#9E2A2B]">
                    {p.soldUnits} u ({formatKg(p.soldKg)})
                  </span>
                </div>
                <div className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg p-2.5">
                  <span className="text-[10px] text-[#6E5D4F] block">Pool conjunto</span>
                  <span className="font-mono font-bold text-[#1E4D38]">
                    {p.sharedPoolUnits} u ({formatKg(p.sharedPoolKg)})
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-[#DFD3C3] grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-[10px] text-[#6E5D4F] block">Recaudado</span>
                  <span className="font-mono font-bold text-[#2A1B12]">
                    {formatCLP(p.collectedClp)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#6E5D4F] block">Rendido</span>
                  <span className="font-mono font-bold text-[#1E4D38]">
                    {formatCLP(p.settledClp)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#6E5D4F] block">Saldo Pendiente</span>
                  <span
                    className={`font-mono font-bold ${
                      p.pendingSettlementClp > 0 ? "text-[#9E2A2B]" : "text-[#143326]"
                    }`}
                  >
                    {formatCLP(p.pendingSettlementClp)}
                  </span>
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Joint Unallocated Consignments (e.g. initial 3 kg to Diego & Karen) */}
      {jointConsignments.length > 0 && (
        <section className="bg-[#FFFDF9] border border-[#1E4D38]/40 rounded-2xl p-5 space-y-4">
          <div>
            <span className="font-mono text-[10px] uppercase tracking-widest text-[#1E4D38] font-bold">
              Entregas Conjuntas Pendientes de Asignación Individual
            </span>
            <h2 className="text-base font-bold text-[#143326]">
              Stock entregado en conjunto a socios (sin asumir distribución interna)
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                  <th className="py-2 pr-3">Código</th>
                  <th className="py-2 pr-3">Destinatarios</th>
                  <th className="py-2 pr-3 text-right">Entregado</th>
                  <th className="py-2 pr-3 text-right">Asignado</th>
                  <th className="py-2 pr-3 text-right">Por asignar</th>
                  <th className="py-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFD3C3]/60">
                {jointConsignments.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold text-[#143326]">
                      {c.consignmentCode}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[#2A1B12]">
                      {c.jointPartnerNames.join(" y ")}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {c.quantityUnits} bolsas ({formatKg(c.weightKg)})
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#1E4D38]">
                      {c.allocatedUnits} bolsas
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#9E2A2B]">
                      {c.unallocatedUnits} bolsas
                    </td>
                    <td className="py-2.5 font-mono text-[10px]">{c.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {userRole === "ADMIN" && (
            <form
              onSubmit={handleAllocate}
              className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-semibold text-[#143326] mb-1">
                  Entrega conjunta
                </label>
                <select
                  value={allocConsId}
                  onChange={(e) => setAllocConsId(e.target.value)}
                  className="w-full bg-[#FFFDF9] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  {jointConsignments.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.consignmentCode} ({c.unallocatedUnits} disp.)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#143326] mb-1">
                  Asignar a socio
                </label>
                <select
                  value={allocPartnerId}
                  onChange={(e) => setAllocPartnerId(e.target.value)}
                  className="w-full bg-[#FFFDF9] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#143326] mb-1">
                  Bolsas a asignar
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={allocUnits}
                  onChange={(e) => setAllocUnits(e.target.value)}
                  className="w-full bg-[#FFFDF9] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                className="bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] text-xs font-semibold py-2 px-4 rounded-lg"
              >
                Asignar individualmente
              </button>
            </form>
          )}
        </section>
      )}

      {/* Operations Forms: Deliver Consignment (ADMIN) + Register Settlement */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {userRole === "ADMIN" && (
          <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#143326]">
                Registrar Entrega en Consignación
              </h2>
              <p className="text-xs text-[#6E5D4F]">
                Descuenta de Bodega Central e incrementa inventario en socios.
                No se contabiliza como venta.
              </p>
            </div>
            <form onSubmit={handleDeliver} className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeliveryMode("individual")}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg border ${
                    deliveryMode === "individual"
                      ? "bg-[#143326] text-[#FAF6F0] border-[#143326]"
                      : "bg-[#FAF6F0] text-[#4A3F35] border-[#DFD3C3]"
                  }`}
                >
                  Socio Individual
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryMode("joint");
                    setDeliveryJointIds(partners.map((p) => p.id));
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg border ${
                    deliveryMode === "joint"
                      ? "bg-[#143326] text-[#FAF6F0] border-[#143326]"
                      : "bg-[#FAF6F0] text-[#4A3F35] border-[#DFD3C3]"
                  }`}
                >
                  Entrega Conjunta
                </button>
              </div>

              {deliveryMode === "individual" ? (
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Socio destinatario
                  </label>
                  <select
                    value={deliveryPartnerId}
                    onChange={(e) => setDeliveryPartnerId(e.target.value)}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  >
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg p-3 text-xs">
                  <span className="font-semibold text-[#143326] block mb-1.5">
                    Destinatarios conjuntos:
                  </span>
                  <div className="flex flex-wrap gap-3">
                    {partners.map((p) => (
                      <label key={p.id} className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={deliveryJointIds.includes(p.id)}
                          onChange={(e) =>
                            setDeliveryJointIds((prev) =>
                              e.target.checked
                                ? [...prev, p.id]
                                : prev.filter((id) => id !== p.id)
                            )
                          }
                        />
                        <span>{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Cantidad (bolsas 250g)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={deliveryUnits}
                    onChange={(e) => setDeliveryUnits(e.target.value)}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                  />
                  <span className="text-[11px] font-mono text-[#6E5D4F]">
                    Total: {formatKg(Number(deliveryUnits || 0) * 0.25)}
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Motivo
                  </label>
                  <input
                    required
                    value={deliveryReason}
                    onChange={(e) => setDeliveryReason(e.target.value)}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                  Observaciones
                </label>
                <input
                  value={deliveryObs}
                  onChange={(e) => setDeliveryObs(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] font-semibold text-xs py-2.5 rounded-lg"
              >
                Registrar Entrega en Consignación
              </button>
            </form>
          </section>
        )}

        {(userRole === "ADMIN" || canRegisterSettlements) && (
          <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#143326]">
                Registrar Rendición de Dinero
              </h2>
              <p className="text-xs text-[#6E5D4F]">
                Actualiza el saldo pendiente de rendición del socio y registra
                comprobante.
              </p>
            </div>
            <form onSubmit={handleSettlement} className="space-y-3">
              {userRole === "ADMIN" && (
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Socio
                  </label>
                  <select
                    value={settPartnerId}
                    onChange={(e) => setSettPartnerId(e.target.value)}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  >
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Pendiente: {formatCLP(p.pendingSettlementClp)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Monto rendido (CLP) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={settAmount}
                    onChange={(e) => setSettAmount(e.target.value)}
                    placeholder="13990"
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Método de pago
                  </label>
                  <select
                    value={settMethod}
                    onChange={(e) =>
                      setSettMethod(
                        e.target.value as
                          | "TRANSFERENCIA"
                          | "EFECTIVO"
                          | "TARJETA"
                          | "OTRO"
                      )
                    }
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  >
                    <option value="TRANSFERENCIA">Transferencia</option>
                    <option value="EFECTIVO">Efectivo</option>
                    <option value="TARJETA">Tarjeta</option>
                    <option value="OTRO">Otro</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    N° Comprobante / Ref.
                  </label>
                  <input
                    value={settRef}
                    onChange={(e) => setSettRef(e.target.value)}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Observaciones
                  </label>
                  <input
                    value={settNotes}
                    onChange={(e) => setSettNotes(e.target.value)}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full bg-[#9E2A2B] hover:bg-[#7D2021] text-white font-semibold text-xs py-2.5 rounded-lg"
              >
                Registrar Rendición
              </button>
            </form>
          </section>
        )}
      </div>

      {/* Settlements History */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold text-[#143326]">
          Historial de Rendiciones ({settlements.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                <th className="py-2 pr-3">Código / Fecha</th>
                <th className="py-2 pr-3">Socio</th>
                <th className="py-2 pr-3 text-right">Monto CLP</th>
                <th className="py-2 pr-3">Método / Ref.</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2">Registrado por</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD3C3]/60">
              {settlements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#6E5D4F]">
                    Aún no hay rendiciones registradas.
                  </td>
                </tr>
              ) : (
                settlements.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3">
                      <span className="font-mono font-bold text-[#143326] block">
                        {s.settlementCode}
                      </span>
                      <span className="font-mono text-[10px] text-[#6E5D4F]">
                        {new Date(s.settlementDate).toLocaleString("es-CL")}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-semibold">{s.partnerName}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#1E4D38]">
                      {formatCLP(s.amountClp)}
                    </td>
                    <td className="py-2.5 pr-3">
                      {s.paymentMethod} {s.referenceNumber ? `· ${s.referenceNumber}` : ""}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[10px]">{s.status}</td>
                    <td className="py-2.5 text-[#4A3F35]">
                      {s.registeredByName || "-"}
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
