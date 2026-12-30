"use client";

import React, { useEffect, useState, useCallback } from "react";
import { formatCLP, formatKg } from "@/lib/money";
import type {
  PartnerCardDTO,
  ConsignmentRecordDTO,
  SettlementRecordDTO,
} from "@/lib/services/partners";
import { Download, UserPlus, Link2, RotateCcw } from "lucide-react";
import AdminFeedbackBanner, { type AdminFeedbackMsg } from "./AdminFeedbackBanner";

interface AdminUserOption {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "SOCIO" | "OPERADOR";
  phone: string | null;
  isActive: boolean;
  canRegisterSettlements: boolean;
  partnerId: string | null;
  partnerName: string | null;
}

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
  const [recentConsignments, setRecentConsignments] = useState<ConsignmentRecordDTO[]>([]);
  const [settlements, setSettlements] = useState<SettlementRecordDTO[]>([]);
  const [users, setUsers] = useState<AdminUserOption[]>([]);
  const [totalUnits, setTotalUnits] = useState(0);
  const [warehouseUnits, setWarehouseUnits] = useState<number | null>(null);
  const [warehouseKg, setWarehouseKg] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<AdminFeedbackMsg | null>(null);

  // Create partner form (ADMIN) — from existing user OR standalone
  const [showCreatePartner, setShowCreatePartner] = useState(false);
  const [createMode, setCreateMode] = useState<"from_user" | "standalone">("from_user");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [newPartnerName, setNewPartnerName] = useState("");
  const [newPartnerEmail, setNewPartnerEmail] = useState("");
  const [newPartnerPhone, setNewPartnerPhone] = useState("");
  const [newPartnerNotes, setNewPartnerNotes] = useState("");
  const [promoteOperatorToSocio, setPromoteOperatorToSocio] = useState(false);
  const [newPartnerCanSettle, setNewPartnerCanSettle] = useState(true);
  const [creatingPartner, setCreatingPartner] = useState(false);
  const [linkingPartnerId, setLinkingPartnerId] = useState<string | null>(null);
  const [cardUserSelection, setCardUserSelection] = useState<Record<string, string>>({});

  // Deliver consignment form (ADMIN)
  const [deliveryMode, setDeliveryMode] = useState<"individual" | "joint">("individual");
  const [deliveryPartnerId, setDeliveryPartnerId] = useState("");
  const [deliveryJointIds, setDeliveryJointIds] = useState<string[]>([]);
  const [deliveryUnits, setDeliveryUnits] = useState("12");
  const [deliveryReason, setDeliveryReason] = useState("Comercialización");
  const [deliveryObs, setDeliveryObs] = useState("");
  const [submittingDeliver, setSubmittingDeliver] = useState(false);
  const [deliverFeedback, setDeliverFeedback] = useState<AdminFeedbackMsg | null>(null);

  // Return consignment form (ADMIN)
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [returnPartnerId, setReturnPartnerId] = useState("");
  const [returnUnits, setReturnUnits] = useState("1");
  const [returnReason, setReturnReason] = useState("Devolución de consignación a bodega");
  const [submittingReturn, setSubmittingReturn] = useState(false);

  // Allocate joint consignment form (ADMIN)
  const [allocConsId, setAllocConsId] = useState("");
  const [allocPartnerId, setAllocPartnerId] = useState("");
  const [allocUnits, setAllocUnits] = useState("6");
  const [submittingAllocate, setSubmittingAllocate] = useState(false);

  // Settlement form (ADMIN or authorized SOCIO)
  const [settPartnerId, setSettPartnerId] = useState(userPartnerId || "");
  const [settAmount, setSettAmount] = useState("");
  const [settMethod, setSettMethod] = useState<"TRANSFERENCIA" | "EFECTIVO" | "TARJETA" | "OTRO">("TRANSFERENCIA");
  const [settRef, setSettRef] = useState("");
  const [settNotes, setSettNotes] = useState("");
  const [submittingSettlement, setSubmittingSettlement] = useState(false);
  const [settlementFeedback, setSettlementFeedback] = useState<AdminFeedbackMsg | null>(null);

  const availableUsers = users.filter((u) => !u.partnerId);
  const selectedUser = availableUsers.find((u) => u.id === selectedUserId) || null;

  const effectiveDeliveryPartnerId = deliveryPartnerId || partners[0]?.id || "";
  const effectiveAllocPartnerId = allocPartnerId || partners[0]?.id || "";
  const effectiveAllocConsId = allocConsId || jointConsignments[0]?.id || "";
  const effectiveSettPartnerId =
    userRole === "SOCIO" ? userPartnerId || "" : settPartnerId || partners[0]?.id || "";
  const effectiveReturnPartnerId =
    returnPartnerId || partners.find((p) => p.availableUnits > 0)?.id || partners[0]?.id || "";

  const applySelectedUser = useCallback((u: AdminUserOption | null) => {
    if (!u) {
      setSelectedUserId("");
      setNewPartnerName("");
      setNewPartnerEmail("");
      setNewPartnerPhone("");
      setPromoteOperatorToSocio(false);
      setNewPartnerCanSettle(true);
      return;
    }
    setSelectedUserId(u.id);
    setNewPartnerName(u.name);
    setNewPartnerEmail(u.email);
    setNewPartnerPhone(u.phone || "");
    setPromoteOperatorToSocio(false);
    setNewPartnerCanSettle(u.canRegisterSettlements);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const requests: Promise<Response>[] = [
        fetch("/api/admin/partners", { cache: "no-store" }),
        fetch("/api/admin/settlements", { cache: "no-store" }),
      ];
      if (userRole === "ADMIN") {
        requests.push(fetch("/api/admin/users", { cache: "no-store" }));
      }
      const [pRes, sRes, uRes] = await Promise.all(requests);
      const pJson = await pRes.json();
      const sJson = await sRes.json();
      if (pRes.ok) {
        const loadedPartners: PartnerCardDTO[] = pJson.partners || [];
        const loadedJoint: ConsignmentRecordDTO[] = pJson.jointConsignments || [];
        setPartners(loadedPartners);
        setJointConsignments(loadedJoint);
        setRecentConsignments(pJson.recentConsignments || []);
        setTotalUnits(pJson.totalConsignmentUnits || 0);
        setWarehouseUnits(
          typeof pJson.warehouseAvailableUnits === "number"
            ? pJson.warehouseAvailableUnits
            : null
        );
        setWarehouseKg(
          typeof pJson.warehouseAvailableKg === "number"
            ? pJson.warehouseAvailableKg
            : null
        );
        const firstPartnerId = loadedPartners[0]?.id || "";
        if (firstPartnerId) {
          setDeliveryPartnerId((prev) => prev || firstPartnerId);
          setAllocPartnerId((prev) => prev || firstPartnerId);
          if (!userPartnerId) {
            setSettPartnerId((prev) => prev || firstPartnerId);
          }
        }
        const firstJointId = loadedJoint[0]?.id || "";
        if (firstJointId) {
          setAllocConsId((prev) => prev || firstJointId);
        }
      }
      if (sRes.ok) {
        setSettlements(sJson.settlements || []);
      }
      if (uRes && uRes.ok) {
        const uJson = await uRes.json();
        const loadedUsers: AdminUserOption[] = uJson.users || [];
        setUsers(loadedUsers);
      }
    } finally {
      setLoading(false);
    }
  }, [userPartnerId, userRole]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleOpenCreatePartner = () => {
    const nextOpen = !showCreatePartner;
    setShowCreatePartner(nextOpen);
    if (nextOpen) {
      if (availableUsers.length > 0) {
        setCreateMode("from_user");
        applySelectedUser(availableUsers[0]);
      } else {
        setCreateMode("standalone");
        applySelectedUser(null);
      }
      setNewPartnerNotes("");
    }
  };

  const handleCreatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setCreatingPartner(true);
    try {
      const payload =
        createMode === "from_user"
          ? {
              userId: selectedUserId,
              name: newPartnerName.trim() || undefined,
              email: newPartnerEmail.trim() || null,
              phone: newPartnerPhone.trim() || null,
              notes: newPartnerNotes.trim() || null,
              promoteOperatorToSocio:
                selectedUser?.role === "OPERADOR" ? promoteOperatorToSocio : false,
              canRegisterSettlements:
                selectedUser?.role === "SOCIO" ||
                (selectedUser?.role === "OPERADOR" && promoteOperatorToSocio)
                  ? newPartnerCanSettle
                  : undefined,
            }
          : {
              name: newPartnerName.trim(),
              email: newPartnerEmail.trim() || null,
              phone: newPartnerPhone.trim() || null,
              notes: newPartnerNotes.trim() || null,
            };

      const res = await fetch("/api/admin/partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error creando socio.");

      setMsg({
        type: "ok",
        text: `Socio "${json.name}" creado correctamente con ubicación de consignación ${json.locationCode}${
          json.userId ? " y vinculado al usuario existente." : "."
        }`,
      });
      setShowCreatePartner(false);
      applySelectedUser(null);
      setNewPartnerNotes("");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setCreatingPartner(false);
    }
  };

  const handleLinkUserToPartner = async (partnerId: string, partnerName: string) => {
    const uid = cardUserSelection[partnerId];
    if (!uid) return;
    setMsg(null);
    setLinkingPartnerId(partnerId);
    try {
      const res = await fetch(`/api/admin/users/${uid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linkPartnerId: partnerId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error vinculando usuario.");
      setMsg({
        type: "ok",
        text: `Usuario vinculado correctamente a la ficha de socio "${partnerName}".`,
      });
      setCardUserSelection((prev) => {
        const next = { ...prev };
        delete next[partnerId];
        return next;
      });
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setLinkingPartnerId(null);
    }
  };

  const handleDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingDeliver) return;
    setMsg(null);
    setDeliverFeedback(null);

    const qty = Math.floor(Number(deliveryUnits));
    if (!Number.isFinite(qty) || qty <= 0) {
      const errFeedback: AdminFeedbackMsg = {
        type: "err",
        text: "Ingresa una cantidad válida de bolsas (entero mayor a 0).",
      };
      setDeliverFeedback(errFeedback);
      setMsg(errFeedback);
      return;
    }

    if (deliveryMode === "individual" && !effectiveDeliveryPartnerId) {
      const errFeedback: AdminFeedbackMsg = {
        type: "err",
        text: "Selecciona un socio destinatario para la entrega.",
      };
      setDeliverFeedback(errFeedback);
      setMsg(errFeedback);
      return;
    }

    setSubmittingDeliver(true);
    try {
      const payload =
        deliveryMode === "joint"
          ? {
              jointPartnerIds:
                deliveryJointIds.length > 0
                  ? deliveryJointIds
                  : partners.map((p) => p.id),
              quantityUnits: qty,
              reason: deliveryReason,
              observations: deliveryObs || null,
            }
          : {
              partnerId: effectiveDeliveryPartnerId,
              quantityUnits: qty,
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

      const targetPartnerName =
        deliveryMode === "individual"
          ? partners.find((p) => p.id === effectiveDeliveryPartnerId)?.name
          : "entrega conjunta";
      const okFeedback: AdminFeedbackMsg = {
        type: "ok",
        text: `Entrega ${json.consignmentCode} registrada para ${targetPartnerName || "socio"} (${json.quantityUnits} bolsas · ${formatKg(json.weightKg)}). No contabilizada como venta.`,
      };
      setDeliverFeedback(okFeedback);
      setMsg(okFeedback);
      setDeliveryObs("");
      setDeliveryUnits("12");
      await loadData();
    } catch (err) {
      const errFeedback: AdminFeedbackMsg = {
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      };
      setDeliverFeedback(errFeedback);
      setMsg(errFeedback);
    } finally {
      setSubmittingDeliver(false);
    }
  };

  const handleReturnToWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingReturn || !effectiveReturnPartnerId) return;
    setMsg(null);
    setSubmittingReturn(true);
    try {
      const res = await fetch("/api/admin/consignments/return", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerId: effectiveReturnPartnerId,
          quantityUnits: Math.floor(Number(returnUnits)),
          reason: returnReason,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando devolución.");
      setMsg({
        type: "ok",
        text: `Devolución registrada (${json.movement.quantityUnits} bolsas · ${formatKg(json.movement.weightKg)}) desde ${json.partnerName} hacia Bodega Central.`,
      });
      setShowReturnForm(false);
      setReturnUnits("1");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    } finally {
      setSubmittingReturn(false);
    }
  };

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingAllocate) return;
    setMsg(null);
    setSubmittingAllocate(true);
    try {
      const res = await fetch("/api/admin/consignments/allocate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consignmentId: effectiveAllocConsId,
          partnerId: effectiveAllocPartnerId,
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
    } finally {
      setSubmittingAllocate(false);
    }
  };

  const handleSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingSettlement) return;
    setMsg(null);
    setSettlementFeedback(null);
    setSubmittingSettlement(true);
    try {
      const res = await fetch("/api/admin/settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerId: effectiveSettPartnerId,
          amountClp: Number(settAmount),
          paymentMethod: settMethod,
          referenceNumber: settRef || null,
          notes: settNotes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando rendición.");
      const okFeedback: AdminFeedbackMsg = {
        type: "ok",
        text: `Rendición ${json.settlementCode} por ${formatCLP(json.amountClp)} registrada. Saldo pendiente actualizado: ${formatCLP(json.pendingSettlementClp)}.`,
      };
      setSettlementFeedback(okFeedback);
      setMsg(okFeedback);
      setSettAmount("");
      setSettRef("");
      setSettNotes("");
      await loadData();
    } catch (err) {
      const errFeedback: AdminFeedbackMsg = {
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      };
      setSettlementFeedback(errFeedback);
      setMsg(errFeedback);
    } finally {
      setSubmittingSettlement(false);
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
        <div className="flex flex-wrap gap-2">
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
          {userRole === "ADMIN" && (
            <button
              type="button"
              onClick={() => setShowReturnForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 bg-[#FFFDF9] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#4A3F35] text-xs font-semibold px-3.5 py-2 rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {showReturnForm ? "Cerrar devolución" : "Devolver a Bodega"}
            </button>
          )}
          {userRole === "ADMIN" && (
            <button
              type="button"
              onClick={handleOpenCreatePartner}
              className="inline-flex items-center gap-1.5 bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] text-xs font-semibold px-3.5 py-2 rounded-lg"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {showCreatePartner ? "Cerrar" : "+ Nuevo Socio"}
            </button>
          )}
        </div>
      </div>

      <AdminFeedbackBanner msg={msg} onDismiss={() => setMsg(null)} />

      {/* Return Consignment to Warehouse Form (ADMIN) */}
      {userRole === "ADMIN" && showReturnForm && (
        <section className="bg-[#FFFDF9] border border-[#9E2A2B]/30 rounded-2xl p-5 space-y-3 shadow-xs">
          <div>
            <span className="font-mono text-[10px] uppercase tracking-widest text-[#9E2A2B] font-bold">
              Movimiento Compensatorio de Consignación
            </span>
            <h2 className="text-base font-bold text-[#143326]">
              Devolver Stock de Socio a Bodega Central
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Registra una <code>DEVOLUCION</code> trazable en el ledger que retorna bolsas no vendidas desde un socio hacia Bodega Central.
            </p>
          </div>
          <form
            onSubmit={handleReturnToWarehouse}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Socio origen
              </label>
              <select
                value={effectiveReturnPartnerId}
                onChange={(e) => setReturnPartnerId(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
              >
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.availableUnits} bolsas disp.)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Bolsas a devolver
              </label>
              <input
                type="number"
                min={1}
                required
                value={returnUnits}
                onChange={(e) => setReturnUnits(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                Motivo *
              </label>
              <input
                required
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submittingReturn}
              className="bg-[#9E2A2B] hover:bg-[#7D2021] disabled:opacity-50 text-white text-xs font-semibold py-2 px-4 rounded-lg"
            >
              {submittingReturn ? "Devolviendo..." : "Confirmar Devolución"}
            </button>
          </form>
        </section>
      )}

      {/* Create Partner Form (ADMIN) */}
      {userRole === "ADMIN" && showCreatePartner && (
        <section className="bg-[#FFFDF9] border border-[#143326]/30 rounded-2xl p-5 space-y-4 shadow-xs">
          <div>
            <span className="font-mono text-[10px] uppercase tracking-widest text-[#9E2A2B] font-bold">
              Alta de Socio Comercializador
            </span>
            <h2 className="text-base font-bold text-[#143326]">
              Crear Ficha de Socio y Ubicación de Consignación
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Puedes crear un socio directamente a partir de un usuario existente (quedará vinculado automáticamente) o dar de alta una nueva ficha sin cuenta de usuario todavía.
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setCreateMode("from_user");
                if (!selectedUserId && availableUsers[0]) {
                  applySelectedUser(availableUsers[0]);
                }
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg border ${
                createMode === "from_user"
                  ? "bg-[#143326] text-[#FAF6F0] border-[#143326]"
                  : "bg-[#FAF6F0] text-[#4A3F35] border-[#DFD3C3]"
              }`}
            >
              Desde usuario existente ({availableUsers.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateMode("standalone");
                applySelectedUser(null);
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg border ${
                createMode === "standalone"
                  ? "bg-[#143326] text-[#FAF6F0] border-[#143326]"
                  : "bg-[#FAF6F0] text-[#4A3F35] border-[#DFD3C3]"
              }`}
            >
              Nueva ficha (sin usuario aún)
            </button>
          </div>

          {createMode === "from_user" && availableUsers.length === 0 ? (
            <div className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-xl p-4 text-xs text-[#4A3F35] space-y-2">
              <p className="font-semibold text-[#143326]">
                Todos los usuarios registrados ya tienen una ficha de socio vinculada.
              </p>
              <p>
                Puedes crear primero el usuario en <strong>Precios y Seguridad</strong> o cambiar a la pestaña <strong>Nueva ficha (sin usuario aún)</strong>.
              </p>
            </div>
          ) : (
            <form onSubmit={handleCreatePartner} className="space-y-3">
              {createMode === "from_user" && (
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Seleccionar usuario existente *
                  </label>
                  <select
                    required
                    value={selectedUserId}
                    onChange={(e) => {
                      const found = availableUsers.find((u) => u.id === e.target.value) || null;
                      applySelectedUser(found);
                    }}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  >
                    <option value="">Elegir usuario...</option>
                    {availableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.email} ({u.role}{u.isActive ? "" : " · INACTIVO"})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Nombre en ficha de socio *
                  </label>
                  <input
                    required
                    minLength={2}
                    value={newPartnerName}
                    onChange={(e) => setNewPartnerName(e.target.value)}
                    placeholder="Nombre del socio"
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Correo de contacto
                  </label>
                  <input
                    type="email"
                    value={newPartnerEmail}
                    onChange={(e) => setNewPartnerEmail(e.target.value)}
                    placeholder="correo@selvaalta.cl"
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                    Teléfono (opcional)
                  </label>
                  <input
                    value={newPartnerPhone}
                    onChange={(e) => setNewPartnerPhone(e.target.value)}
                    placeholder="+569 ..."
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2A1B12] mb-1">
                  Observaciones (opcional)
                </label>
                <input
                  value={newPartnerNotes}
                  onChange={(e) => setNewPartnerNotes(e.target.value)}
                  placeholder="Ej: Comercialización zona oriente / socio fundador"
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>

              {createMode === "from_user" && selectedUser && (
                <div className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-xl p-3 text-xs space-y-2">
                  {selectedUser.role === "ADMIN" && (
                    <p className="text-[#143326]">
                      <strong>Rol protegido:</strong> esta cuenta conservará su rol{" "}
                      <span className="font-mono font-bold">ADMIN</span> y además quedará habilitada como socio comercializador con su propia ubicación de consignación.
                    </p>
                  )}
                  {selectedUser.role === "OPERADOR" && (
                    <label className="flex items-center gap-2 text-[#2A1B12] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={promoteOperatorToSocio}
                        onChange={(e) => setPromoteOperatorToSocio(e.target.checked)}
                      />
                      <span>
                        Cambiar rol de <strong className="font-mono">OPERADOR</strong> a{" "}
                        <strong className="font-mono">SOCIO</strong> (habilita acceso individual en /admin/socios)
                      </span>
                    </label>
                  )}
                  {(selectedUser.role === "SOCIO" ||
                    (selectedUser.role === "OPERADOR" && promoteOperatorToSocio)) && (
                    <label className="flex items-center gap-2 text-[#2A1B12] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newPartnerCanSettle}
                        onChange={(e) => setNewPartnerCanSettle(e.target.checked)}
                      />
                      <span>Autorizar registro directo de rendiciones para este usuario</span>
                    </label>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreatePartner(false)}
                  className="bg-[#FAF6F0] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#4A3F35] text-xs font-semibold px-4 py-2 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingPartner || (createMode === "from_user" && !selectedUserId)}
                  className="bg-[#143326] hover:bg-[#1E4D38] disabled:opacity-50 text-[#FAF6F0] text-xs font-semibold px-4 py-2 rounded-lg"
                >
                  {creatingPartner ? "Creando socio..." : "Crear Socio y Ubicación"}
                </button>
              </div>
            </form>
          )}
        </section>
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
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#143326]">{p.name}</h2>
                  <p className="text-xs text-[#6E5D4F]">
                    {p.email || "Sin correo"} {p.phone ? `· ${p.phone}` : ""}
                  </p>
                  <div className="mt-1">
                    {p.userId ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-[#1E4D38]/10 text-[#143326] border border-[#1E4D38]/25">
                        Cuenta vinculada: {p.linkedUserEmail || "activa"} ({p.linkedUserRole || "SOCIO"})
                      </span>
                    ) : (
                      <span className="inline-flex items-center font-mono text-[10px] px-2 py-0.5 rounded bg-[#F3ECE1] text-[#6E5D4F] border border-[#DFD3C3]">
                        Sin cuenta de usuario vinculada
                      </span>
                    )}
                  </div>
                </div>
                <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded bg-[#F3ECE1] text-[#143326] border border-[#DFD3C3] whitespace-nowrap">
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

              {userRole === "ADMIN" && !p.userId && availableUsers.length > 0 && (
                <div className="pt-3 border-t border-[#DFD3C3]/70 flex items-center gap-2">
                  <select
                    value={cardUserSelection[p.id] || ""}
                    onChange={(e) =>
                      setCardUserSelection((prev) => ({
                        ...prev,
                        [p.id]: e.target.value,
                      }))
                    }
                    className="flex-1 bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-1.5 text-[11px]"
                  >
                    <option value="">Vincular a usuario existente...</option>
                    {availableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email} · {u.role})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!cardUserSelection[p.id] || linkingPartnerId === p.id}
                    onClick={() => handleLinkUserToPartner(p.id, p.name)}
                    className="inline-flex items-center gap-1 bg-[#143326] hover:bg-[#1E4D38] disabled:opacity-40 text-[#FAF6F0] text-[11px] font-semibold px-3 py-1.5 rounded-lg whitespace-nowrap"
                  >
                    <Link2 className="w-3 h-3" />
                    {linkingPartnerId === p.id ? "Vinculando..." : "Vincular"}
                  </button>
                </div>
              )}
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
                  value={effectiveAllocConsId}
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
                  value={effectiveAllocPartnerId}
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
                disabled={submittingAllocate}
                className="bg-[#143326] hover:bg-[#1E4D38] disabled:opacity-50 text-[#FAF6F0] text-xs font-semibold py-2 px-4 rounded-lg"
              >
                {submittingAllocate ? "Asignando..." : "Asignar individualmente"}
              </button>
            </form>
          )}
        </section>
      )}

      {/* Operations Forms: Deliver Consignment (ADMIN) + Register Settlement */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {userRole === "ADMIN" && (
          <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#143326]">
                  Registrar Entrega en Consignación
                </h2>
                <p className="text-xs text-[#6E5D4F]">
                  Descuenta de Bodega Central e incrementa inventario en socios.
                  No se contabiliza como venta.
                </p>
              </div>
              {warehouseUnits !== null && (
                <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded bg-[#FAF6F0] border border-[#DFD3C3] text-[#143326] whitespace-nowrap">
                  Bodega: {warehouseUnits} bolsas ({formatKg(warehouseKg ?? warehouseUnits * 0.25)})
                </span>
              )}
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
                    value={effectiveDeliveryPartnerId}
                    onChange={(e) => {
                      setDeliveryPartnerId(e.target.value);
                      setDeliverFeedback(null);
                    }}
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
                    max={warehouseUnits !== null && warehouseUnits > 0 ? warehouseUnits : undefined}
                    required
                    value={deliveryUnits}
                    onChange={(e) => {
                      setDeliveryUnits(e.target.value);
                      setDeliverFeedback(null);
                    }}
                    className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                  />
                  <span
                    className={`text-[11px] font-mono block mt-0.5 ${
                      warehouseUnits !== null && Number(deliveryUnits || 0) > warehouseUnits
                        ? "text-[#9E2A2B] font-semibold"
                        : "text-[#6E5D4F]"
                    }`}
                  >
                    Total: {formatKg(Number(deliveryUnits || 0) * 0.25)}
                    {warehouseUnits !== null && Number(deliveryUnits || 0) > warehouseUnits
                      ? ` · Excede stock en bodega (${warehouseUnits})`
                      : ""}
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

              {deliverFeedback && (
                <div
                  role={deliverFeedback.type === "ok" ? "status" : "alert"}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold border ${
                    deliverFeedback.type === "ok"
                      ? "bg-[#1E4D38]/10 border-[#1E4D38]/30 text-[#143326]"
                      : "bg-[#9E2A2B]/10 border-[#9E2A2B]/30 text-[#9E2A2B]"
                  }`}
                >
                  {deliverFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingDeliver || partners.length === 0}
                className="w-full bg-[#143326] hover:bg-[#1E4D38] disabled:opacity-50 text-[#FAF6F0] font-semibold text-xs py-2.5 rounded-lg transition-colors"
              >
                {submittingDeliver
                  ? "Registrando entrega en consignación..."
                  : "Registrar Entrega en Consignación"}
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
                    value={effectiveSettPartnerId}
                    onChange={(e) => {
                      setSettPartnerId(e.target.value);
                      setSettlementFeedback(null);
                    }}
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

              {settlementFeedback && (
                <div
                  role={settlementFeedback.type === "ok" ? "status" : "alert"}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold border ${
                    settlementFeedback.type === "ok"
                      ? "bg-[#1E4D38]/10 border-[#1E4D38]/30 text-[#143326]"
                      : "bg-[#9E2A2B]/10 border-[#9E2A2B]/30 text-[#9E2A2B]"
                  }`}
                >
                  {settlementFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingSettlement}
                className="w-full bg-[#9E2A2B] hover:bg-[#7D2021] disabled:opacity-50 text-white font-semibold text-xs py-2.5 rounded-lg transition-colors"
              >
                {submittingSettlement ? "Registrando rendición..." : "Registrar Rendición"}
              </button>
            </form>
          </section>
        )}
      </div>

      {/* Consignment Deliveries History (Individual + Joint) */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold text-[#143326]">
          Historial de Entregas en Consignación ({recentConsignments.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                <th className="py-2 pr-3">Código / Fecha</th>
                <th className="py-2 pr-3">Destinatario</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3 text-right">Cantidad</th>
                <th className="py-2 pr-3">Motivo</th>
                <th className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD3C3]/60">
              {recentConsignments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#6E5D4F]">
                    Aún no hay entregas en consignación registradas.
                  </td>
                </tr>
              ) : (
                recentConsignments.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-3">
                      <span className="font-mono font-bold text-[#143326] block">
                        {c.consignmentCode}
                      </span>
                      <span className="font-mono text-[10px] text-[#6E5D4F]">
                        {new Date(c.deliveredAt).toLocaleString("es-CL")}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-[#2A1B12]">
                      {c.isJointDelivery
                        ? c.jointPartnerNames.join(" y ")
                        : c.partnerName || "-"}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#FAF6F0] border border-[#DFD3C3] text-[#143326]">
                        {c.isJointDelivery ? "CONJUNTA" : "INDIVIDUAL"}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#143326] whitespace-nowrap">
                      {c.quantityUnits} u ({formatKg(c.weightKg)})
                    </td>
                    <td className="py-2.5 pr-3 text-[#4A3F35]">
                      {c.reason}
                      {c.observations ? (
                        <span className="block text-[10px] text-[#6E5D4F]">
                          {c.observations}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 font-mono text-[10px]">{c.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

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
