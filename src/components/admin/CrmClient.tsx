"use client";

import React, { useEffect, useState, useCallback } from "react";
import { formatCLP, formatKg } from "@/lib/money";
import type { CustomerDTO, PipelineStage } from "@/lib/services/crm";
import { Download } from "lucide-react";

const PIPELINE_STAGES: Array<{ id: PipelineStage; label: string }> = [
  { id: "PROSPECTO", label: "Prospecto" },
  { id: "CONTACTADO", label: "Contactado" },
  { id: "MUESTRA_ENTREGADA", label: "Muestra entregada" },
  { id: "EN_EVALUACION", label: "En evaluación" },
  { id: "NEGOCIACION", label: "Negociación" },
  { id: "CLIENTE_ACTIVO", label: "Cliente activo" },
  { id: "CLIENTE_INACTIVO", label: "Cliente inactivo" },
];

export default function CrmClient() {
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [pipelineCounts, setPipelineCounts] = useState<Record<string, number>>({});
  const [sampleMetrics, setSampleMetrics] = useState({
    totalSamplesDelivered: 0,
    totalSampleUnits: 0,
    totalSampleKg: 0,
    prospectsWithSamples: 0,
    convertedProspects: 0,
    conversionRatePercent: 0,
  });
  const [samples, setSamples] = useState<
    Array<{
      id: string;
      sampleCode: string;
      customerName: string;
      quantityUnits: number;
      weightKg: number;
      deliveredAt: string;
      feedback: string | null;
      converted: boolean;
    }>
  >([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // New Customer Form
  const [customerType, setCustomerType] = useState("CAFETERIA");
  const [commercialName, setCommercialName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [rut, setRut] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [comuna, setComuna] = useState("");
  const [estimatedMonthlyKg, setEstimatedMonthlyKg] = useState("");
  const [observations, setObservations] = useState("");

  // Commercial Sample Form
  const [sampleCustomerId, setSampleCustomerId] = useState("");
  const [sampleUnits, setSampleUnits] = useState("1");
  const [sampleFeedback, setSampleFeedback] = useState("");

  const loadData = useCallback(async () => {
    const [cRes, sRes] = await Promise.all([
      fetch("/api/admin/customers", { cache: "no-store" }),
      fetch("/api/admin/samples", { cache: "no-store" }),
    ]);
    if (cRes.ok) {
      const cJson = await cRes.json();
      setCustomers(cJson.customers || []);
      setPipelineCounts(cJson.pipelineCounts || {});
      if (cJson.sampleMetrics) setSampleMetrics(cJson.sampleMetrics);
      if (!sampleCustomerId && cJson.customers?.[0]) {
        setSampleCustomerId(cJson.customers[0].id);
      }
    }
    if (sRes.ok) {
      setSamples((await sRes.json()).samples || []);
    }
  }, [sampleCustomerId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await fetch("/api/admin/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerType,
          commercialName,
          legalName: legalName || null,
          rut: rut || null,
          contactName: contactName || null,
          phone: phone || null,
          email: email || null,
          address: address || null,
          comuna: comuna || null,
          estimatedMonthlyKg: estimatedMonthlyKg ? Number(estimatedMonthlyKg) : null,
          observations: observations || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error creando cliente.");
      setMsg({ type: "ok", text: `Cliente "${commercialName}" creado en el CRM.` });
      setCommercialName("");
      setLegalName("");
      setRut("");
      setContactName("");
      setPhone("");
      setEmail("");
      setAddress("");
      setComuna("");
      setEstimatedMonthlyKg("");
      setObservations("");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  const handleRegisterSample = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await fetch("/api/admin/samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: sampleCustomerId,
          quantityUnits: Number(sampleUnits),
          feedback: sampleFeedback || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error registrando muestra.");
      setMsg({
        type: "ok",
        text: `Muestra ${json.sampleCode} (${json.quantityUnits} bolsas) registrada para ${json.customerName}. Descontada de bodega sin contabilizar como venta.`,
      });
      setSampleFeedback("");
      await loadData();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  const handleStageChange = async (customerId: string, pipelineStage: string) => {
    const res = await fetch(`/api/admin/customers/${customerId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pipelineStage }),
    });
    if (res.ok) {
      await loadData();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold">
            Captación y Seguimiento Comercial
          </p>
          <h1 className="text-2xl font-bold text-[#143326]">
            CRM B2B, Clientes y Muestras Comerciales
          </h1>
        </div>
        <a
          href="/api/admin/reports/export?type=b2b_customers&format=xlsx"
          className="inline-flex items-center gap-1.5 bg-[#FFFDF9] hover:bg-[#F3ECE1] border border-[#DFD3C3] text-[#143326] text-xs font-semibold px-3.5 py-2 rounded-lg"
        >
          <Download className="w-3.5 h-3.5" />
          Exportar Clientes B2B Excel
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

      {/* Pipeline Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {PIPELINE_STAGES.map((st) => (
          <div
            key={st.id}
            className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl p-3 text-center"
          >
            <span className="font-mono text-lg font-bold text-[#143326] block">
              {pipelineCounts[st.id] ?? 0}
            </span>
            <span className="text-[11px] text-[#6E5D4F]">{st.label}</span>
          </div>
        ))}
      </div>

      {/* Conversion KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#143326] text-[#FAF6F0] rounded-xl p-4">
          <span className="text-[11px] text-[#D5CBB8] block">
            Muestras Comerciales Entregadas
          </span>
          <span className="font-mono text-xl font-bold">
            {sampleMetrics.totalSampleUnits} bolsas ({formatKg(sampleMetrics.totalSampleKg)})
          </span>
          <span className="text-[11px] text-[#A9BFA8] block">
            {sampleMetrics.totalSamplesDelivered} entregas registradas (sin contabilizar como venta)
          </span>
        </div>
        <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl p-4">
          <span className="text-[11px] text-[#6E5D4F] block">
            Prospectos con Muestra
          </span>
          <span className="font-mono text-xl font-bold text-[#143326]">
            {sampleMetrics.prospectsWithSamples}
          </span>
          <span className="text-[11px] text-[#6E5D4F] block">
            Convertidos a cliente activo: {sampleMetrics.convertedProspects}
          </span>
        </div>
        <div className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-xl p-4">
          <span className="text-[11px] text-[#6E5D4F] block">
            Tasa de Conversión de Muestras
          </span>
          <span className="font-mono text-xl font-bold text-[#9E2A2B]">
            {sampleMetrics.conversionRatePercent}%
          </span>
          <span className="text-[11px] text-[#6E5D4F] block">
            De muestra entregada a primera venta reconocida
          </span>
        </div>
      </div>

      {/* Forms: New Customer + Deliver Sample */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#143326]">
            Registrar Cliente o Prospecto
          </h2>
          <form onSubmit={handleCreateCustomer} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Tipo *</label>
                <select
                  value={customerType}
                  onChange={(e) => setCustomerType(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="CAFETERIA">Cafetería</option>
                  <option value="RESTAURANTE">Restaurante</option>
                  <option value="HOTEL">Hotel</option>
                  <option value="EMPRESA">Empresa</option>
                  <option value="DISTRIBUIDOR">Distribuidor</option>
                  <option value="CONSUMIDOR_FINAL">Consumidor final</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">
                  Nombre comercial *
                </label>
                <input
                  required
                  value={commercialName}
                  onChange={(e) => setCommercialName(e.target.value)}
                  placeholder="Ej: Cafetería Barrio Italia"
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Razón social</label>
                <input
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">RUT</label>
                <input
                  value={rut}
                  onChange={(e) => setRut(e.target.value)}
                  placeholder="77.123.456-K"
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Consumo est. (kg/mes)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={estimatedMonthlyKg}
                  onChange={(e) => setEstimatedMonthlyKg(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Contacto</label>
                <input
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Teléfono</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Correo</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Dirección</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Comuna</label>
                <input
                  value={comuna}
                  onChange={(e) => setComuna(e.target.value)}
                  className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Observaciones</label>
              <input
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              className="bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] text-xs font-semibold px-4 py-2.5 rounded-lg"
            >
              Guardar en CRM
            </button>
          </form>
        </section>

        <section className="lg:col-span-5 bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#143326]">
              Entregar Muestra Comercial
            </h2>
            <p className="text-xs text-[#6E5D4F]">
              Descuenta desde Bodega Central como MUESTRA_COMERCIAL y avanza el
              prospecto sin contabilizar venta.
            </p>
          </div>
          <form onSubmit={handleRegisterSample} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Prospecto / Cliente *
              </label>
              <select
                required
                value={sampleCustomerId}
                onChange={(e) => setSampleCustomerId(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs"
              >
                <option value="">Seleccionar prospecto...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.commercialName} ({c.pipelineStage})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Cantidad (bolsas 250g) *
              </label>
              <input
                type="number"
                min={1}
                required
                value={sampleUnits}
                onChange={(e) => setSampleUnits(e.target.value)}
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Feedback / Notas de degustación
              </label>
              <textarea
                rows={3}
                value={sampleFeedback}
                onChange={(e) => setSampleFeedback(e.target.value)}
                placeholder="Ej: Prueba en espresso doble, excelente dulzor..."
                className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3 py-2 text-xs resize-none"
              />
            </div>
            <button
              type="submit"
              disabled={!sampleCustomerId}
              className="w-full bg-[#9E2A2B] hover:bg-[#7D2021] text-white font-semibold text-xs py-2.5 rounded-lg disabled:opacity-50"
            >
              Registrar Entrega de Muestra
            </button>
          </form>

          {samples.length > 0 && (
            <div className="pt-3 border-t border-[#DFD3C3] space-y-2">
              <h3 className="font-mono text-[10px] uppercase tracking-wider text-[#6E5D4F] font-bold">
                Últimas Muestras
              </h3>
              {samples.slice(0, 5).map((s) => (
                <div
                  key={s.id}
                  className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg p-2.5 text-xs flex items-center justify-between"
                >
                  <div>
                    <span className="font-semibold text-[#143326] block">
                      {s.customerName}
                    </span>
                    <span className="font-mono text-[10px] text-[#6E5D4F]">
                      {s.sampleCode} · {s.quantityUnits} bolsas ({formatKg(s.weightKg)})
                    </span>
                  </div>
                  <span
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded ${
                      s.converted
                        ? "bg-[#1E4D38]/15 text-[#143326]"
                        : "bg-[#EFE4D2] text-[#6E5D4F]"
                    }`}
                  >
                    {s.converted ? "Convertido" : "En seguimiento"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Directory Table */}
      <section className="bg-[#FFFDF9] border border-[#DFD3C3] rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold text-[#143326]">
          Directorio de Clientes y Prospectos ({customers.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#DFD3C3] text-left font-mono uppercase text-[10px] text-[#6E5D4F]">
                <th className="py-2 pr-3">Nombre Comercial / RUT</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3">Contacto</th>
                <th className="py-2 pr-3 text-right">Est. kg/mes</th>
                <th className="py-2 pr-3 text-right">Muestras</th>
                <th className="py-2 pr-3 text-right">Ventas</th>
                <th className="py-2">Estado Pipeline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD3C3]/60">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#6E5D4F]">
                    Aún no hay clientes o prospectos registrados.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-3">
                      <span className="font-bold text-[#143326] block">
                        {c.commercialName}
                      </span>
                      <span className="font-mono text-[10px] text-[#6E5D4F]">
                        {c.legalName || ""} {c.rut ? `· RUT ${c.rut}` : ""}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {c.customerType}
                    </td>
                    <td className="py-2.5 pr-3 text-[#4A3F35]">
                      <span className="block">{c.contactName || "-"}</span>
                      <span className="text-[11px] text-[#6E5D4F]">
                        {c.phone || ""} {c.email ? `· ${c.email}` : ""}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {c.estimatedMonthlyKg ?? "-"}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {c.samplesUnits} u
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#143326]">
                      {formatCLP(c.salesTotalClp)}
                    </td>
                    <td className="py-2.5">
                      <select
                        value={c.pipelineStage}
                        onChange={(e) => handleStageChange(c.id, e.target.value)}
                        className="bg-[#FAF6F0] border border-[#DFD3C3] rounded px-2 py-1 text-[11px]"
                      >
                        {PIPELINE_STAGES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label}
                          </option>
                        ))}
                      </select>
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
