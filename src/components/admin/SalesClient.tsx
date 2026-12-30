"use client";

import React, { useEffect, useState, useCallback } from "react";
import { formatCLP, formatKg } from "@/lib/money";
import { Download } from "lucide-react";
import AdminFeedbackBanner from "./AdminFeedbackBanner";

interface SaleRow {
  id: string;
  operationNumber: string;
  legacyOrderNumber: string | null;
  saleType: "B2C" | "B2B";
  channelCode: string;
  channelName: string;
  customerName: string;
  partnerName: string | null;
  status: string;
  isRecognizedSale: boolean;
  totalUnits: number;
  totalWeightKg: number;
  unitPriceClp: number;
  subtotalClp: number;
  authorizedDiscountClp: number;
  shippingClp: number;
  totalClp: number;
  netAmountClp: number;
  ivaAmountClp: number;
  paymentMethod: string;
  paymentStatus: string;
  saleDate: string;
  notes: string | null;
}

interface ParsedDispatchNotes {
  address?: string;
  phone?: string;
  email?: string;
  extraNotes?: string;
  raw?: string;
}

function parseDispatchNotes(notes: string | null | undefined): ParsedDispatchNotes | null {
  if (!notes || !notes.trim()) return null;
  const trimmed = notes.trim();
  const match = trimmed.match(
    /^(.+?)\.\s*Tel:\s*(.+?)\.\s*Email:\s*([^\s|]+)(?:\s*\|\s*(.+))?$/
  );
  if (match) {
    return {
      address: match[1].trim(),
      phone: match[2].trim(),
      email: match[3].trim(),
      extraNotes: match[4]?.trim() || undefined,
    };
  }
  return { raw: trimmed };
}

function buildCustomerWhatsAppHref(
  phone: string,
  customerName: string,
  orderRef: string
): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return null;
  const normalized =
    digits.startsWith("56")
      ? digits
      : digits.length === 9 && digits.startsWith("9")
        ? `56${digits}`
        : digits;
  const text = encodeURIComponent(
    `Hola ${customerName}, te escribimos de Selva Alta Roasters por tu pedido ${orderRef} para coordinar el pago y despacho.`
  );
  return `https://wa.me/${normalized}?text=${text}`;
}

export default function SalesClient({
  userRole,
  userPartnerId,
}: {
  userRole: string;
  userPartnerId: string | null;
}) {
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [channels, setChannels] = useState<Array<{ code: string; name: string }>>([]);
  const [partners, setPartners] = useState<Array<{ id: string; name: string }>>([]);
  const [customers, setCustomers] = useState<Array<{ id: string; commercialName: string; isB2B: boolean }>>([]);
  const [activePrice, setActivePrice] = useState<number>(13990);
  const [pack1kgPrice, setPack1kgPrice] = useState<number>(49990);
  const [pack3kgPrice, setPack3kgPrice] = useState<number>(129990);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Create Sale form
  const [saleType, setSaleType] = useState<"B2C" | "B2B">("B2C");
  const [channelCode, setChannelCode] = useState(
    userRole === "SOCIO" ? "VENTA_SOCIO" : "VENTA_DIRECTA"
  );
  const [partnerId, setPartnerId] = useState(userPartnerId || "");
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [tierCode, setTierCode] = useState<"UNIT_250G" | "PACK_1KG" | "PACK_3KG">("UNIT_250G");
  const [quantityUnits, setQuantityUnits] = useState("1");
  const [grind, setGrind] = useState("Grano Entero");
  const [status, setStatus] = useState("CONFIRMADO");
  const [paymentMethod, setPaymentMethod] = useState("TRANSFERENCIA");
  const [discountClp, setDiscountClp] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const requests: Promise<Response>[] = [
        fetch("/api/admin/sales", { cache: "no-store" }),
        fetch("/api/admin/channels", { cache: "no-store" }),
        fetch("/api/admin/pricing", { cache: "no-store" }),
      ];
      if (userRole !== "SOCIO") {
        requests.push(fetch("/api/admin/partners", { cache: "no-store" }));
        requests.push(fetch("/api/admin/customers", { cache: "no-store" }));
      }
      const [sRes, chRes, prRes, pRes, cRes] = await Promise.all(requests);
      if (sRes.ok) setSales((await sRes.json()).sales || []);
      if (chRes.ok) setChannels((await chRes.json()).channels || []);
      if (prRes.ok) {
        const pr = await prRes.json();
        setActivePrice(pr.pricing?.effectivePriceClp ?? 13990);
        setPack1kgPrice(pr.pricing?.pack1kgEffectivePriceClp ?? 49990);
        setPack3kgPrice(pr.pricing?.pack3kgEffectivePriceClp ?? 129990);
      }
      if (pRes && pRes.ok) setPartners((await pRes.json()).partners || []);
      if (cRes && cRes.ok) setCustomers((await cRes.json()).customers || []);
    } finally {
      setLoading(false);
    }
  }, [userRole]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleTierChange = (nextTier: "UNIT_250G" | "PACK_1KG" | "PACK_3KG") => {
    setTierCode(nextTier);
    const current = Number(quantityUnits || 0);
    if (nextTier === "PACK_1KG" && (current <= 0 || current % 4 !== 0)) {
      setQuantityUnits("4");
    } else if (nextTier === "PACK_3KG" && (current <= 0 || current % 12 !== 0)) {
      setQuantityUnits("12");
    } else if (nextTier === "UNIT_250G" && current <= 0) {
      setQuantityUnits("1");
    }
  };

  const qtyNum = Math.max(0, Number(quantityUnits || 0));
  const tierSubtotal =
    tierCode === "PACK_1KG"
      ? (qtyNum / 4) * pack1kgPrice
      : tierCode === "PACK_3KG"
        ? (qtyNum / 12) * pack3kgPrice
        : activePrice * qtyNum;

  const estimatedTotal = Math.max(
    0,
    Math.round(tierSubtotal) -
      (userRole === "ADMIN" ? Number(discountClp || 0) : 0)
  );

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMsg(null);
    try {
      const effectivePartnerId =
        userRole === "SOCIO"
          ? userPartnerId
          : channelCode === "VENTA_SOCIO"
            ? partnerId || null
            : null;

      const res = await fetch("/api/admin/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          saleType,
          channelCode: userRole === "SOCIO" ? "VENTA_SOCIO" : channelCode,
          customerId: customerId || null,
          customerName: customerName || undefined,
          partnerId: effectivePartnerId,
          status,
          paymentMethod,
          authorizedDiscountClp: userRole === "ADMIN" ? Number(discountClp || 0) : 0,
          discountReason: discountReason || null,
          notes: notes || null,
          items: [
            {
              quantityUnits: Number(quantityUnits),
              grind,
              tierCode,
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando venta.");
      setMsg({
        type: "ok",
        text: `Operación ${json.operationNumber} registrada (${json.status}) por ${formatCLP(json.totalClp)}.`,
      });
      setCustomerName("");
      setDiscountClp("0");
      setDiscountReason("");
      setNotes("");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (saleId: string, newStatus: string) => {
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/sales/${saleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "No se pudo actualizar estado.");
      setMsg({
        type: "ok",
        text: `Operación ${json.operationNumber} actualizada a ${json.status}.`,
      });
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
            Operaciones Comerciales B2C y B2B
          </p>
          <h1 className="text-2xl font-bold text-[#143326]">
            Ventas y Gestión de Pedidos
          </h1>
        </div>
        <a
          href="/api/admin/reports/export?type=sales_period&format=xlsx"
          className="inline-flex items-center gap-1.5 bg-[#FFFDF9] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#143326] text-xs font-semibold px-3.5 py-2 rounded-lg"
        >
          <Download className="w-3.5 h-3.5" />
          Exportar Ventas Excel
        </a>
      </div>

      <AdminFeedbackBanner msg={msg} onDismiss={() => setMsg(null)} />

      {/* New Sale / Order Form */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Registrar Nueva Venta o Pedido
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Tarifas centralizadas vigentes:{" "}
              <strong className="font-mono text-[#143326]">
                250g {formatCLP(activePrice)}
              </strong>{" "}
              ·{" "}
              <strong className="font-mono text-[#143326]">
                Pack 1 kg {formatCLP(pack1kgPrice)}
              </strong>{" "}
              ·{" "}
              <strong className="font-mono text-[#143326]">
                Caja 3 kg {formatCLP(pack3kgPrice)}
              </strong>
              . Los pedidos en estado PENDIENTE reservan stock sin reconocerse como
              venta hasta confirmarse.
            </p>
          </div>
          <span className="font-mono text-base font-bold text-[#9E2A2B] bg-[#F3ECE1] border border-[#DFD3C3] px-3 py-1 rounded-lg">
            Total est.: {formatCLP(estimatedTotal)}
          </span>
        </div>

        <form onSubmit={handleCreateSale} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Tipo
              </label>
              <select
                value={saleType}
                onChange={(e) => setSaleType(e.target.value as "B2C" | "B2B")}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              >
                <option value="B2C">B2C (Consumidor final)</option>
                <option value="B2B">B2B (Cafetería / Empresa)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Canal
              </label>
              <select
                value={userRole === "SOCIO" ? "VENTA_SOCIO" : channelCode}
                disabled={userRole === "SOCIO"}
                onChange={(e) => setChannelCode(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs disabled:opacity-70"
              >
                {channels.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {userRole !== "SOCIO" && channelCode === "VENTA_SOCIO" && (
              <div>
                <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                  Socio vendedor *
                </label>
                <select
                  required
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                >
                  <option value="">Seleccionar socio...</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Tarifa oficial
              </label>
              <select
                value={tierCode}
                onChange={(e) =>
                  handleTierChange(
                    e.target.value as "UNIT_250G" | "PACK_1KG" | "PACK_3KG"
                  )
                }
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              >
                <option value="UNIT_250G">
                  Unitaria 250g ({formatCLP(activePrice)})
                </option>
                <option value="PACK_1KG">
                  Pack 1 Kilo · 4×250g ({formatCLP(pack1kgPrice)})
                </option>
                <option value="PACK_3KG">
                  Caja 3 Kilos · 12×250g ({formatCLP(pack3kgPrice)})
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Cantidad (bolsas 250g) *
              </label>
              <input
                type="number"
                min={tierCode === "PACK_3KG" ? 12 : tierCode === "PACK_1KG" ? 4 : 1}
                step={tierCode === "PACK_3KG" ? 12 : tierCode === "PACK_1KG" ? 4 : 1}
                required
                value={quantityUnits}
                onChange={(e) => setQuantityUnits(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
              />
              <span className="text-[11px] font-mono text-[#6E5D4F]">
                {formatKg(qtyNum * 0.25)}
                {tierCode === "PACK_1KG" && qtyNum >= 4
                  ? ` · ${qtyNum / 4} pack(s) 1 kg`
                  : tierCode === "PACK_3KG" && qtyNum >= 12
                    ? ` · ${qtyNum / 12} caja(s) 3 kg`
                    : ""}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Estado inicial
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              >
                <option value="PENDIENTE">Pendiente (solo reserva stock)</option>
                <option value="CONFIRMADO">Confirmado (venta reconocida)</option>
                <option value="PAGADO">Pagado (venta reconocida)</option>
                <option value="PREPARANDO">Preparando</option>
                <option value="DESPACHADO">Despachado</option>
                <option value="ENTREGADO">Entregado</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {userRole !== "SOCIO" && (
              <div>
                <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                  Cliente registrado (opcional)
                </label>
                <select
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    const found = customers.find((c) => c.id === e.target.value);
                    if (found) setCustomerName(found.commercialName);
                  }}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                >
                  <option value="">Cliente nuevo / rápido</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.commercialName} ({c.isB2B ? "B2B" : "B2C"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Nombre del cliente
              </label>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ej: Cliente particular o nombre comercial"
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Método de pago
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              >
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="EFECTIVO">Efectivo</option>
                <option value="TARJETA">Tarjeta</option>
                <option value="WEBPAY">Webpay</option>
                <option value="CREDITO_B2B">Crédito B2B</option>
                <option value="POR_DEFINIR">Por definir</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Presentación / Molienda
              </label>
              <select
                value={grind}
                onChange={(e) => setGrind(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              >
                <option value="Grano Entero">Grano Entero (Disponible)</option>
                <option value="Moka Italiana (Fina)" disabled>
                  Cafetera Italiana / Moka (Próximamente)
                </option>
                <option value="Prensa Francesa (Gruesa)" disabled>
                  Prensa Francesa (Próximamente)
                </option>
                <option value="Espresso de Barra (Extra Fina)" disabled>
                  Espresso (Próximamente)
                </option>
                <option value="Filtro V60 / Goteo (Media)" disabled>
                  Filtro / Goteo (Próximamente)
                </option>
              </select>
            </div>
          </div>

          {userRole === "ADMIN" && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                  Descuento autorizado CLP (solo ADMIN)
                </label>
                <input
                  type="number"
                  min={0}
                  value={discountClp}
                  onChange={(e) => setDiscountClp(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                  Motivo descuento
                </label>
                <input
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  placeholder="Ej: Volumen B2B acordado"
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                  Notas
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="bg-[#9E2A2B] hover:bg-[#7D2021] text-white font-semibold text-xs px-5 py-2.5 rounded-lg disabled:opacity-50"
          >
            {submitting
              ? "Procesando operación..."
              : `Registrar Operación (${formatCLP(estimatedTotal)})`}
          </button>
        </form>
      </section>

      {/* Sales Table */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold text-[#143326]">
          Historial de Operaciones ({sales.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                <th className="py-2 pr-3">Operación</th>
                <th className="py-2 pr-3">Cliente / Canal</th>
                <th className="py-2 pr-3 text-right">Cant.</th>
                <th className="py-2 pr-3 text-right">Precio Unit.</th>
                <th className="py-2 pr-3 text-right">Total CLP</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2">Transición</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD3C3]/60">
              {loading && sales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#6E5D4F]">
                    Cargando ventas y pedidos...
                  </td>
                </tr>
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#6E5D4F]">
                    Aún no se registran ventas ni pedidos.
                  </td>
                </tr>
              ) : (
                sales.map((s) => {
                  const dispatch = parseDispatchNotes(s.notes);
                  const orderRef = s.legacyOrderNumber || s.operationNumber;
                  const waHref = dispatch?.phone
                    ? buildCustomerWhatsAppHref(
                        dispatch.phone,
                        s.customerName,
                        orderRef
                      )
                    : null;

                  return (
                    <tr key={s.id} className="align-top">
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span className="font-mono font-bold text-[#143326] block">
                          {s.operationNumber}
                        </span>
                        {s.legacyOrderNumber && (
                          <span className="inline-block font-mono text-[10px] font-bold bg-[#EFE4D2] text-[#9E2A2B] border border-[#D8C3A5] px-1.5 py-0.5 rounded mt-0.5">
                            Web {s.legacyOrderNumber}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-[#6E5D4F] block mt-0.5">
                          {new Date(s.saleDate).toLocaleString("es-CL")}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 min-w-[220px]">
                        <span className="font-semibold text-[#2A1B12] block">
                          {s.customerName}
                        </span>
                        <span className="text-[11px] text-[#6E5D4F] block">
                          {s.saleType} · {s.channelName}
                          {s.partnerName ? ` · Socio: ${s.partnerName}` : ""}
                        </span>
                        {dispatch && (
                          <div className="mt-1.5 bg-[#FAF6F0] border border-[#DFD3C3]/80 rounded-lg px-2.5 py-1.5 text-[11px] text-[#4A3F35] space-y-0.5 max-w-md">
                            {dispatch.address ? (
                              <>
                                <p className="font-medium text-[#2A1B12] leading-snug">
                                  📍 {dispatch.address}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px]">
                                  {dispatch.phone &&
                                    (waHref ? (
                                      <a
                                        href={waHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-mono font-semibold text-[#143326] hover:text-[#9E2A2B] underline decoration-[#143326]/40"
                                      >
                                        WhatsApp: {dispatch.phone}
                                      </a>
                                    ) : (
                                      <span className="font-mono">
                                        Tel: {dispatch.phone}
                                      </span>
                                    ))}
                                  {dispatch.email && (
                                    <a
                                      href={`mailto:${dispatch.email}`}
                                      className="font-mono text-[#6E5D4F] hover:text-[#9E2A2B] underline decoration-[#DFD3C3]"
                                    >
                                      {dispatch.email}
                                    </a>
                                  )}
                                </div>
                                {dispatch.extraNotes && (
                                  <p className="text-[10px] text-[#6E5D4F] italic pt-0.5">
                                    Nota: {dispatch.extraNotes}
                                  </p>
                                )}
                              </>
                            ) : (
                              <p className="leading-snug">{dispatch.raw}</p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                        {s.totalUnits} u ({formatKg(s.totalWeightKg)})
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-[#4A3F35] whitespace-nowrap">
                        {formatCLP(s.unitPriceClp)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                        <span className="font-bold text-[#143326] block">
                          {formatCLP(s.totalClp)}
                        </span>
                        {s.shippingClp > 0 ? (
                          <span className="text-[10px] text-[#6E5D4F] block">
                            Incl. envío {formatCLP(s.shippingClp)}
                          </span>
                        ) : s.channelCode === "TIENDA_WEB" ? (
                          <span className="text-[10px] text-[#1E4D38] block">
                            Envío gratis
                          </span>
                        ) : null}
                        {s.authorizedDiscountClp > 0 && (
                          <span className="text-[10px] text-[#9E2A2B] block">
                            Desc. -{formatCLP(s.authorizedDiscountClp)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span
                          className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded ${
                            s.status === "CANCELADO"
                              ? "bg-[#9E2A2B]/15 text-[#9E2A2B]"
                              : s.isRecognizedSale
                                ? "bg-[#1E4D38]/15 text-[#143326]"
                                : "bg-[#EFE4D2] text-[#6E5D4F]"
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="py-2.5 whitespace-nowrap">
                        {s.status !== "CANCELADO" ? (
                          <select
                            aria-label={`Cambiar estado ${s.operationNumber}`}
                            value={s.status}
                            onChange={(e) =>
                              handleStatusChange(s.id, e.target.value)
                            }
                            className="bg-[#FAF6F0] border border-[#DFD3C3] rounded px-2 py-1 text-[11px]"
                          >
                            <option value="PENDIENTE">Pendiente</option>
                            <option value="CONFIRMADO">Confirmado</option>
                            <option value="PAGADO">Pagado</option>
                            <option value="PREPARANDO">Preparando</option>
                            <option value="DESPACHADO">Despachado</option>
                            <option value="ENTREGADO">Entregado</option>
                            <option value="CANCELADO">
                              Cancelar (revertir stock)
                            </option>
                          </select>
                        ) : (
                          <span className="text-[11px] text-[#6E5D4F]">
                            Anulada
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
