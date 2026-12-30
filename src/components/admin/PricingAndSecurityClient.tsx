"use client";

import React, { useEffect, useState, useCallback } from "react";
import { formatCLP } from "@/lib/money";
import type { ActivePricingDTO, PricingHistoryItem } from "@/lib/services/pricing";
import AdminFeedbackBanner from "./AdminFeedbackBanner";

export default function PricingAndSecurityClient() {
  const [pricing, setPricing] = useState<ActivePricingDTO | null>(null);
  const [history, setHistory] = useState<PricingHistoryItem[]>([]);
  const [users, setUsers] = useState<
    Array<{
      id: string;
      email: string;
      name: string;
      role: string;
      isActive: boolean;
      canRegisterSettlements: boolean;
      partnerId: string | null;
      partnerName: string | null;
    }>
  >([]);
  const [partners, setPartners] = useState<
    Array<{ id: string; name: string; userId: string | null }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      userEmail: string | null;
      userRole: string | null;
      action: string;
      entityType: string;
      createdAt: string;
    }>
  >([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Pricing form
  const [regularPrice, setRegularPrice] = useState("17990");
  const [promoPrice, setPromoPrice] = useState("13990");
  const [pack1kgPrice, setPack1kgPrice] = useState("49990");
  const [pack3kgPrice, setPack3kgPrice] = useState("129990");
  const [promoActive, setPromoActive] = useState(true);
  const [promoStartsAt, setPromoStartsAt] = useState("");
  const [promoEndsAt, setPromoEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [savingPricing, setSavingPricing] = useState(false);

  // New User form
  const [uEmail, setUEmail] = useState("");
  const [uName, setUName] = useState("");
  const [uPass, setUPass] = useState("");
  const [uRole, setURole] = useState<"ADMIN" | "SOCIO" | "OPERADOR">("SOCIO");
  const [uLinkPartnerId, setULinkPartnerId] = useState("__CREATE_NEW__");
  const [uCanSettle, setUCanSettle] = useState(true);

  const unlinkedPartners = partners.filter((pt) => !pt.userId);

  const loadAll = useCallback(async () => {
    const [pRes, uRes, aRes, ptRes] = await Promise.all([
      fetch("/api/admin/pricing", { cache: "no-store" }),
      fetch("/api/admin/users", { cache: "no-store" }),
      fetch("/api/admin/audit?limit=40", { cache: "no-store" }),
      fetch("/api/admin/partners", { cache: "no-store" }),
    ]);
    if (pRes.ok) {
      const pj = await pRes.json();
      setPricing(pj.pricing);
      setHistory(pj.history || []);
      if (pj.pricing) {
        setRegularPrice(String(pj.pricing.regularPriceClp));
        setPromoPrice(
          pj.pricing.promoPriceClp !== null ? String(pj.pricing.promoPriceClp) : ""
        );
        setPack1kgPrice(
          pj.pricing.pack1kgPriceClp !== null && pj.pricing.pack1kgPriceClp !== undefined
            ? String(pj.pricing.pack1kgPriceClp)
            : ""
        );
        setPack3kgPrice(
          pj.pricing.pack3kgPriceClp !== null && pj.pricing.pack3kgPriceClp !== undefined
            ? String(pj.pricing.pack3kgPriceClp)
            : ""
        );
        setPromoActive(Boolean(pj.pricing.promoActive));
        setPromoStartsAt(
          pj.pricing.promoStartsAt ? pj.pricing.promoStartsAt.slice(0, 16) : ""
        );
        setPromoEndsAt(
          pj.pricing.promoEndsAt ? pj.pricing.promoEndsAt.slice(0, 16) : ""
        );
      }
    }
    if (uRes.ok) setUsers((await uRes.json()).users || []);
    if (aRes.ok) setAuditLogs((await aRes.json()).logs || []);
    if (ptRes.ok) setPartners((await ptRes.json()).partners || []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadAll();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setSavingPricing(true);
    try {
      const res = await fetch("/api/admin/pricing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          regularPriceClp: Number(regularPrice),
          promoPriceClp: promoPrice ? Number(promoPrice) : null,
          pack1kgPriceClp: pack1kgPrice ? Number(pack1kgPrice) : null,
          pack3kgPriceClp: pack3kgPrice ? Number(pack3kgPrice) : null,
          promoActive,
          promoStartsAt: promoStartsAt ? new Date(promoStartsAt).toISOString() : null,
          promoEndsAt: promoEndsAt ? new Date(promoEndsAt).toISOString() : null,
          reason: reason || "Actualización desde administración",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error actualizando precios.");
      setMsg({
        type: "ok",
        text: `Tarifas centralizadas actualizadas: 250g ${formatCLP(json.pricing.effectivePriceClp)} · Pack 1 kg ${formatCLP(json.pricing.pack1kgEffectivePriceClp)} · Caja 3 kg ${formatCLP(json.pricing.pack3kgEffectivePriceClp)}. La landing pública y futuras ventas ya reflejan estos valores.`,
      });
      setReason("");
      await loadAll();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setSavingPricing(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const createNewPartner =
        uRole === "SOCIO" && uLinkPartnerId === "__CREATE_NEW__";
      const linkExistingId =
        uRole === "SOCIO" && uLinkPartnerId && uLinkPartnerId !== "__CREATE_NEW__"
          ? uLinkPartnerId
          : null;

      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: uEmail,
          name: uName,
          password: uPass,
          role: uRole,
          canRegisterSettlements: uRole === "ADMIN" ? true : uRole === "SOCIO" ? uCanSettle : false,
          linkPartnerId: linkExistingId,
          createPartnerProfile: createNewPartner,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error creando usuario.");
      setMsg({
        type: "ok",
        text: `Usuario ${json.email} (${json.role}) creado correctamente${
          json.partnerName ? ` y vinculado a la ficha de socio "${json.partnerName}".` : "."
        }`,
      });
      setUEmail("");
      setUName("");
      setUPass("");
      setULinkPartnerId("__CREATE_NEW__");
      await loadAll();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  const handleCreatePartnerFromUser = async (userId: string, userName: string) => {
    setMsg(null);
    setBusyUserId(userId);
    try {
      const res = await fetch("/api/admin/partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error creando ficha de socio.");
      setMsg({
        type: "ok",
        text: `Ficha de socio "${json.name}" creada a partir de ${userName} (ubicación ${json.locationCode}). Ya puedes asignarle café en Socios y Consignación.`,
      });
      await loadAll();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleLinkUserToExistingPartner = async (
    userId: string,
    partnerId: string
  ) => {
    if (!partnerId) return;
    setMsg(null);
    setBusyUserId(userId);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linkPartnerId: partnerId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error vinculando ficha de socio.");
      setMsg({
        type: "ok",
        text: "Usuario vinculado correctamente a la ficha de socio seleccionada.",
      });
      await loadAll();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleUserActive = async (userId: string, nextActive: boolean) => {
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error actualizando estado.");
      setMsg({
        type: "ok",
        text: nextActive ? "Cuenta activada." : "Cuenta desactivada y sesiones cerradas.",
      });
      await loadAll();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold">
          Política de Precio Único y Control de Acceso Maestro
        </p>
        <h1 className="text-2xl font-bold text-[#143326]">
          Precios Centralizados, Usuarios y Auditoría
        </h1>
      </div>

      <AdminFeedbackBanner msg={msg} onDismiss={() => setMsg(null)} />

      {/* Centralized Pricing Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Política Comercial de Precio Único y Tiers por Volumen
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Ningún socio ni vendedor puede fijar precios propios. Las ventas
              históricas conservan intacto el precio al que fueron cerradas.
            </p>
          </div>

          <form onSubmit={handleSavePricing} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Precio Regular 250g (CLP) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={regularPrice}
                  onChange={(e) => setRegularPrice(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-sm font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Precio Promocional 250g (CLP)
                </label>
                <input
                  type="number"
                  min={1}
                  value={promoPrice}
                  onChange={(e) => setPromoPrice(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-sm font-mono font-bold text-[#9E2A2B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-[#FAF6F0]/80 border border-[#DFD3C3] rounded-xl p-3">
              <div>
                <label className="block text-xs font-semibold text-[#143326] mb-1">
                  Pack 1 Kilo · 4×250g (CLP)
                </label>
                <input
                  type="number"
                  min={1}
                  value={pack1kgPrice}
                  onChange={(e) => setPack1kgPrice(e.target.value)}
                  placeholder="49990"
                  className="w-full bg-[#FFFDF9] border border-[#DFD3C3] rounded-lg px-3 py-2 text-sm font-mono font-bold text-[#143326]"
                />
                {Number(pack1kgPrice) > 0 && (
                  <span className="block text-[10px] font-mono text-[#6E5D4F] mt-1">
                    ~{formatCLP(Math.round(Number(pack1kgPrice) / 4))}/bolsa · cerrado
                  </span>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#143326] mb-1">
                  Caja 3 Kilos · 12×250g (CLP)
                </label>
                <input
                  type="number"
                  min={1}
                  value={pack3kgPrice}
                  onChange={(e) => setPack3kgPrice(e.target.value)}
                  placeholder="129990"
                  className="w-full bg-[#FFFDF9] border border-[#DFD3C3] rounded-lg px-3 py-2 text-sm font-mono font-bold text-[#143326]"
                />
                {Number(pack3kgPrice) > 0 && (
                  <span className="block text-[10px] font-mono text-[#6E5D4F] mt-1">
                    ~{formatCLP(Math.round(Number(pack3kgPrice) / 12))}/bolsa · cerrado
                  </span>
                )}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-[#143326] bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={promoActive}
                onChange={(e) => setPromoActive(e.target.checked)}
              />
              <span>Mantener precio promocional activo en landing y ventas</span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Inicio promoción (opcional)
                </label>
                <input
                  type="datetime-local"
                  value={promoStartsAt}
                  onChange={(e) => setPromoStartsAt(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Término promoción (opcional)
                </label>
                <input
                  type="datetime-local"
                  value={promoEndsAt}
                  onChange={(e) => setPromoEndsAt(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Motivo de la modificación *
              </label>
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ej: Ajuste campaña lanzamiento / precios por volumen"
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={savingPricing}
              className="w-full bg-[#9E2A2B] hover:bg-[#7D2021] disabled:opacity-50 text-white font-semibold text-xs py-2.5 rounded-lg"
            >
              {savingPricing
                ? "Guardando y sincronizando..."
                : "Guardar y Sincronizar Tarifas"}
            </button>
          </form>

          {pricing && (
            <div className="bg-[#143326] text-[#FAF6F0] rounded-xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#A9BFA8]">
                  Vista en Landing Pública y Tienda
                </span>
                <span className="font-mono text-[10px] bg-[#9E2A2B] px-2.5 py-0.5 rounded font-bold">
                  {pricing.isPromoEffective
                    ? `-${pricing.discountPercent}% PROMO`
                    : "PRECIO REGULAR"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#FAF6F0]/15">
                <div>
                  <span className="block text-[10px] text-[#A9BFA8]">1 Bolsa (250g)</span>
                  <span className="font-mono text-base font-bold block">
                    {formatCLP(pricing.effectivePriceClp)}
                  </span>
                  {pricing.isPromoEffective && (
                    <span className="font-mono text-[10px] text-[#D5CBB8] line-through">
                      {formatCLP(pricing.regularPriceClp)}
                    </span>
                  )}
                </div>
                <div>
                  <span className="block text-[10px] text-[#A9BFA8]">Pack 1 Kilo</span>
                  <span className="font-mono text-base font-bold block">
                    {formatCLP(pricing.pack1kgEffectivePriceClp)}
                  </span>
                  <span className="font-mono text-[10px] text-[#D5CBB8]">
                    -{pricing.pack1kgDiscountPercent}% · 4×250g
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-[#A9BFA8]">Caja 3 Kilos</span>
                  <span className="font-mono text-base font-bold block">
                    {formatCLP(pricing.pack3kgEffectivePriceClp)}
                  </span>
                  <span className="font-mono text-[10px] text-[#D5CBB8]">
                    -{pricing.pack3kgDiscountPercent}% · 12×250g
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Pricing Modification History */}
        <section className="lg:col-span-6 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-bold text-[#143326]">
            Historial de Modificaciones de Precio
          </h2>
          <div className="overflow-x-auto max-h-[28rem] overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                  <th className="py-2 pr-2">Fecha</th>
                  <th className="py-2 pr-2 text-right">Regular</th>
                  <th className="py-2 pr-2 text-right">Promo</th>
                  <th className="py-2 pr-2 text-right">1 kg</th>
                  <th className="py-2 pr-2 text-right">3 kg</th>
                  <th className="py-2 pr-2">Estado</th>
                  <th className="py-2">Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFD3C3]/60">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 pr-2 font-mono text-[10px] text-[#6E5D4F] whitespace-nowrap">
                      {new Date(h.changedAt).toLocaleString("es-CL")}
                    </td>
                    <td className="py-2 pr-2 text-right font-mono font-semibold whitespace-nowrap">
                      {formatCLP(h.newRegularPriceClp)}
                    </td>
                    <td className="py-2 pr-2 text-right font-mono text-[#9E2A2B] font-semibold whitespace-nowrap">
                      {h.newPromoPriceClp ? formatCLP(h.newPromoPriceClp) : "-"}
                    </td>
                    <td className="py-2 pr-2 text-right font-mono text-[#143326] font-semibold whitespace-nowrap">
                      {h.newPack1kgPriceClp ? formatCLP(h.newPack1kgPriceClp) : "-"}
                    </td>
                    <td className="py-2 pr-2 text-right font-mono text-[#143326] font-semibold whitespace-nowrap">
                      {h.newPack3kgPriceClp ? formatCLP(h.newPack3kgPriceClp) : "-"}
                    </td>
                    <td className="py-2 pr-2 font-mono text-[10px]">
                      {h.newPromoActive ? "ACTIVA" : "INACTIVA"}
                    </td>
                    <td className="py-2 text-[#4A3F35]">{h.reason || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Users & RBAC */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Crear Cuenta de Usuario
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Desde esta cuenta maestra puedes habilitar accesos para socios
              comercializadores, operadores o nuevos administradores.
            </p>
          </div>
          <form onSubmit={handleCreateUser} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Nombre *</label>
              <input
                required
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                placeholder="Nombre completo del usuario"
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Correo *</label>
              <input
                type="email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                placeholder="usuario@selvaalta.cl"
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Contraseña (mín. 8) *
                </label>
                <input
                  type="password"
                  minLength={8}
                  required
                  value={uPass}
                  onChange={(e) => setUPass(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Rol</label>
                <select
                  value={uRole}
                  onChange={(e) =>
                    setURole(e.target.value as "ADMIN" | "SOCIO" | "OPERADOR")
                  }
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="SOCIO">SOCIO</option>
                  <option value="OPERADOR">OPERADOR</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>
            </div>

            {uRole === "SOCIO" && (
              <div className="space-y-2.5 bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg p-3">
                <div>
                  <label className="block text-xs font-semibold text-[#143326] mb-1">
                    Ficha de socio comercializador
                  </label>
                  <select
                    value={uLinkPartnerId}
                    onChange={(e) => setULinkPartnerId(e.target.value)}
                    className="w-full bg-[#FFFDF9] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                  >
                    <option value="__CREATE_NEW__">
                      + Crear nueva ficha de socio automáticamente
                    </option>
                    <option value="">Sin vincular por ahora</option>
                    {partners.map((pt) => (
                      <option
                        key={pt.id}
                        value={pt.id}
                        disabled={Boolean(pt.userId)}
                      >
                        Vincular a: {pt.name}{" "}
                        {pt.userId ? "(ya vinculado)" : "(disponible)"}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#2A1B12] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={uCanSettle}
                    onChange={(e) => setUCanSettle(e.target.checked)}
                  />
                  <span>Autorizar registro directo de rendiciones</span>
                </label>
              </div>
            )}

            <button
              type="submit"
              className="w-full bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] text-xs font-semibold py-2.5 rounded-lg"
            >
              Crear Usuario
            </button>
          </form>
        </section>

        <section className="lg:col-span-7 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Usuarios y Roles ({users.length})
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Puedes crear una ficha de socio a partir de cualquier usuario existente o vincularlo a una ficha disponible.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                  <th className="py-2 pr-3">Nombre</th>
                  <th className="py-2 pr-3">Correo</th>
                  <th className="py-2 pr-3">Rol</th>
                  <th className="py-2 pr-3">Ficha de Socio</th>
                  <th className="py-2 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFD3C3]/60">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-3 font-semibold text-[#143326]">
                      {u.name}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px]">{u.email}</td>
                    <td className="py-2 pr-3">
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#F3ECE1] border border-[#DFD3C3]">
                        {u.role}
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      {u.partnerName ? (
                        <span className="inline-block font-semibold text-[11px] text-[#143326] bg-[#1E4D38]/10 border border-[#1E4D38]/25 px-2 py-0.5 rounded">
                          {u.partnerName}
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyUserId === u.id}
                            onClick={() => handleCreatePartnerFromUser(u.id, u.name)}
                            className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-[#143326] hover:bg-[#1E4D38] disabled:opacity-40 text-[#FAF6F0] whitespace-nowrap"
                          >
                            {busyUserId === u.id ? "Creando..." : "+ Crear socio"}
                          </button>
                          {unlinkedPartners.length > 0 && (
                            <select
                              aria-label={`Vincular ficha de socio a ${u.name}`}
                              disabled={busyUserId === u.id}
                              value=""
                              onChange={(e) =>
                                handleLinkUserToExistingPartner(u.id, e.target.value)
                              }
                              className="bg-[#FAF6F0] border border-[#DFD3C3] rounded px-1.5 py-0.5 text-[10px] text-[#4A3F35]"
                            >
                              <option value="">Vincular a...</option>
                              {unlinkedPartners.map((pt) => (
                                <option key={pt.id} value={pt.id}>
                                  {pt.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleUserActive(u.id, !u.isActive)}
                        className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded border ${
                          u.isActive
                            ? "bg-[#1E4D38]/10 text-[#143326] border-[#1E4D38]/30 hover:bg-[#9E2A2B]/10 hover:text-[#9E2A2B]"
                            : "bg-[#9E2A2B]/10 text-[#9E2A2B] border-[#9E2A2B]/30 hover:bg-[#1E4D38]/10 hover:text-[#143326]"
                        }`}
                      >
                        {u.isActive ? "ACTIVO" : "INACTIVO"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Security & Operations Audit Trail */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold text-[#143326]">
          Auditoría de Operaciones Sensibles
        </h2>
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Usuario / Rol</th>
                <th className="py-2 pr-3">Acción</th>
                <th className="py-2">Entidad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD3C3]/60">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-3 font-mono text-[10px] text-[#6E5D4F]">
                    {new Date(log.createdAt).toLocaleString("es-CL")}
                  </td>
                  <td className="py-2 pr-3">
                    {log.userEmail || "Sistema"}{" "}
                    {log.userRole ? `(${log.userRole})` : ""}
                  </td>
                  <td className="py-2 pr-3 font-mono font-semibold text-[#143326]">
                    {log.action}
                  </td>
                  <td className="py-2 font-mono text-[11px] text-[#6E5D4F]">
                    {log.entityType}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
