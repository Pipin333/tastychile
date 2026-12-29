import crypto from "node:crypto";
import { query, withTransaction } from "@/lib/db";
import { logAudit, type SessionUser } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { unitsToKg } from "@/lib/money";
import {
  recordInventoryMovement,
  resolveDefaultProductAndLot,
} from "./inventory";

export type CustomerType =
  | "CONSUMIDOR_FINAL"
  | "CAFETERIA"
  | "RESTAURANTE"
  | "HOTEL"
  | "EMPRESA"
  | "DISTRIBUIDOR";

export type PipelineStage =
  | "PROSPECTO"
  | "CONTACTADO"
  | "MUESTRA_ENTREGADA"
  | "EN_EVALUACION"
  | "NEGOCIACION"
  | "CLIENTE_ACTIVO"
  | "CLIENTE_INACTIVO";

function generateSampleCode(): string {
  const ts = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `MUE-${ts}-${rand}`;
}

export interface CustomerDTO {
  id: string;
  customerType: CustomerType;
  isB2B: boolean;
  commercialName: string;
  legalName: string | null;
  rut: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  comuna: string | null;
  estimatedMonthlyKg: number | null;
  pipelineStage: PipelineStage;
  observations: string | null;
  samplesCount: number;
  samplesUnits: number;
  salesCount: number;
  salesTotalClp: number;
  createdAt: string;
  updatedAt: string;
}

export async function listCustomers(filters?: {
  isB2B?: boolean;
  pipelineStage?: string;
  customerType?: string;
  search?: string;
}): Promise<{
  customers: CustomerDTO[];
  pipelineCounts: Record<string, number>;
  sampleMetrics: {
    totalSamplesDelivered: number;
    totalSampleUnits: number;
    totalSampleKg: number;
    prospectsWithSamples: number;
    convertedProspects: number;
    conversionRatePercent: number;
  };
}> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters?.isB2B !== undefined) {
    params.push(filters.isB2B);
    conditions.push(`c.is_b2b = $${params.length}`);
  }
  if (filters?.pipelineStage) {
    params.push(filters.pipelineStage);
    conditions.push(`c.pipeline_stage = $${params.length}`);
  }
  if (filters?.customerType) {
    params.push(filters.customerType);
    conditions.push(`c.customer_type = $${params.length}`);
  }
  if (filters?.search?.trim()) {
    params.push(`%${filters.search.trim().toLowerCase()}%`);
    conditions.push(
      `(LOWER(c.commercial_name) LIKE $${params.length} OR LOWER(COALESCE(c.legal_name, '')) LIKE $${params.length} OR LOWER(COALESCE(c.contact_name, '')) LIKE $${params.length} OR LOWER(COALESCE(c.rut, '')) LIKE $${params.length})`
    );
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const res = await query<{
    id: string;
    customer_type: CustomerType;
    is_b2b: boolean;
    commercial_name: string;
    legal_name: string | null;
    rut: string | null;
    contact_name: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    comuna: string | null;
    estimated_monthly_kg: string | null;
    pipeline_stage: PipelineStage;
    observations: string | null;
    samples_count: string;
    samples_units: string;
    sales_count: string;
    sales_total_clp: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT
       c.id, c.customer_type, c.is_b2b, c.commercial_name, c.legal_name,
       c.rut, c.contact_name, c.phone, c.email, c.address, c.comuna,
       c.estimated_monthly_kg, c.pipeline_stage, c.observations,
       c.created_at, c.updated_at,
       COALESCE((SELECT COUNT(*) FROM commercial_samples cs WHERE cs.customer_id = c.id), 0) AS samples_count,
       COALESCE((SELECT SUM(cs.quantity_units) FROM commercial_samples cs WHERE cs.customer_id = c.id), 0) AS samples_units,
       COALESCE((SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.is_recognized_sale = TRUE), 0) AS sales_count,
       COALESCE((SELECT SUM(s.total_clp) FROM sales s WHERE s.customer_id = c.id AND s.is_recognized_sale = TRUE), 0) AS sales_total_clp
     FROM customers c
     ${whereClause}
     ORDER BY c.updated_at DESC, c.created_at DESC`,
    params
  );

  const pipelineCounts: Record<string, number> = {
    PROSPECTO: 0,
    CONTACTADO: 0,
    MUESTRA_ENTREGADA: 0,
    EN_EVALUACION: 0,
    NEGOCIACION: 0,
    CLIENTE_ACTIVO: 0,
    CLIENTE_INACTIVO: 0,
  };

  const customers: CustomerDTO[] = res.rows.map((r) => {
    if (r.is_b2b && pipelineCounts[r.pipeline_stage] !== undefined) {
      pipelineCounts[r.pipeline_stage] += 1;
    }
    return {
      id: r.id,
      customerType: r.customer_type,
      isB2B: r.is_b2b,
      commercialName: r.commercial_name,
      legalName: r.legal_name,
      rut: r.rut,
      contactName: r.contact_name,
      phone: r.phone,
      email: r.email,
      address: r.address,
      comuna: r.comuna,
      estimatedMonthlyKg:
        r.estimated_monthly_kg !== null ? Number(r.estimated_monthly_kg) : null,
      pipelineStage: r.pipeline_stage,
      observations: r.observations,
      samplesCount: Number(r.samples_count),
      samplesUnits: Number(r.samples_units),
      salesCount: Number(r.sales_count),
      salesTotalClp: Number(r.sales_total_clp),
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  });

  const sampleStatsRes = await query<{
    total_samples: string;
    total_units: string;
    prospects_with_samples: string;
    converted_prospects: string;
  }>(
    `SELECT
       COUNT(*) AS total_samples,
       COALESCE(SUM(quantity_units), 0) AS total_units,
       COUNT(DISTINCT customer_id) AS prospects_with_samples,
       COUNT(DISTINCT CASE WHEN converted_to_sale_id IS NOT NULL THEN customer_id END) AS converted_prospects
     FROM commercial_samples`
  );

  const sRow = sampleStatsRes.rows[0];
  const totalSampleUnits = Number(sRow?.total_units ?? 0);
  const prospectsWithSamples = Number(sRow?.prospects_with_samples ?? 0);
  const convertedProspects = Number(sRow?.converted_prospects ?? 0);
  const conversionRatePercent =
    prospectsWithSamples > 0
      ? Math.round((convertedProspects / prospectsWithSamples) * 1000) / 10
      : 0;

  return {
    customers,
    pipelineCounts,
    sampleMetrics: {
      totalSamplesDelivered: Number(sRow?.total_samples ?? 0),
      totalSampleUnits,
      totalSampleKg: unitsToKg(totalSampleUnits),
      prospectsWithSamples,
      convertedProspects,
      conversionRatePercent,
    },
  };
}

export async function createCustomer(
  input: {
    customerType: CustomerType;
    commercialName: string;
    legalName?: string | null;
    rut?: string | null;
    contactName?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    comuna?: string | null;
    estimatedMonthlyKg?: number | null;
    pipelineStage?: PipelineStage;
    observations?: string | null;
  },
  actor: SessionUser | null
) {
  const isB2B = input.customerType !== "CONSUMIDOR_FINAL";
  const stage: PipelineStage =
    input.pipelineStage || (isB2B ? "PROSPECTO" : "CLIENTE_ACTIVO");

  const res = await query<{ id: string }>(
    `INSERT INTO customers (
       customer_type, is_b2b, commercial_name, legal_name, rut,
       contact_name, phone, email, address, comuna,
       estimated_monthly_kg, pipeline_stage, observations, owner_user_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING id`,
    [
      input.customerType,
      isB2B,
      input.commercialName.trim(),
      input.legalName?.trim() || null,
      input.rut?.trim() || null,
      input.contactName?.trim() || null,
      input.phone?.trim() || null,
      input.email?.trim().toLowerCase() || null,
      input.address?.trim() || null,
      input.comuna?.trim() || null,
      input.estimatedMonthlyKg ?? null,
      stage,
      input.observations?.trim() || null,
      actor?.id ?? null,
    ]
  );

  const id = res.rows[0].id;
  await logAudit({
    user: actor,
    action: "CUSTOMER_CREATE",
    entityType: "CUSTOMER",
    entityId: id,
    afterData: {
      commercialName: input.commercialName.trim(),
      customerType: input.customerType,
      isB2B,
      pipelineStage: stage,
    },
  }).catch(() => {});

  return { id, isB2B, pipelineStage: stage };
}

export async function updateCustomer(
  customerId: string,
  input: {
    commercialName?: string;
    legalName?: string | null;
    rut?: string | null;
    contactName?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    comuna?: string | null;
    customerType?: CustomerType;
    estimatedMonthlyKg?: number | null;
    pipelineStage?: PipelineStage;
    observations?: string | null;
  },
  actor: SessionUser
) {
  const existingRes = await query<{ id: string; pipeline_stage: string }>(
    "SELECT id, pipeline_stage FROM customers WHERE id = $1 LIMIT 1",
    [customerId]
  );
  if (!existingRes.rows[0]) {
    throw new DomainError("Cliente no encontrado.", 404, "CUSTOMER_NOT_FOUND");
  }

  const fields: string[] = [];
  const values: unknown[] = [];

  const pushField = (col: string, val: unknown) => {
    values.push(val);
    fields.push(`${col} = $${values.length}`);
  };

  if (input.commercialName !== undefined)
    pushField("commercial_name", input.commercialName.trim());
  if (input.legalName !== undefined)
    pushField("legal_name", input.legalName?.trim() || null);
  if (input.rut !== undefined) pushField("rut", input.rut?.trim() || null);
  if (input.contactName !== undefined)
    pushField("contact_name", input.contactName?.trim() || null);
  if (input.phone !== undefined) pushField("phone", input.phone?.trim() || null);
  if (input.email !== undefined)
    pushField("email", input.email?.trim().toLowerCase() || null);
  if (input.address !== undefined)
    pushField("address", input.address?.trim() || null);
  if (input.comuna !== undefined)
    pushField("comuna", input.comuna?.trim() || null);
  if (input.customerType !== undefined) {
    pushField("customer_type", input.customerType);
    pushField("is_b2b", input.customerType !== "CONSUMIDOR_FINAL");
  }
  if (input.estimatedMonthlyKg !== undefined)
    pushField("estimated_monthly_kg", input.estimatedMonthlyKg);
  if (input.pipelineStage !== undefined)
    pushField("pipeline_stage", input.pipelineStage);
  if (input.observations !== undefined)
    pushField("observations", input.observations?.trim() || null);

  if (fields.length === 0) {
    return { id: customerId };
  }

  fields.push("updated_at = NOW()");
  values.push(customerId);

  await query(
    `UPDATE customers SET ${fields.join(", ")} WHERE id = $${values.length}`,
    values
  );

  await logAudit({
    user: actor,
    action: "CUSTOMER_UPDATE",
    entityType: "CUSTOMER",
    entityId: customerId,
    beforeData: { pipelineStage: existingRes.rows[0].pipeline_stage },
    afterData: input,
  }).catch(() => {});

  return { id: customerId };
}

/**
 * Registers a B2B commercial sample delivery:
 * - Deducts stock from BODEGA_CENTRAL -> MUESTRAS_Y_REGALOS (movement type MUESTRA_COMERCIAL)
 * - NEVER counts as a sale
 * - Automatically moves PROSPECTO/CONTACTADO customers to MUESTRA_ENTREGADA
 */
export async function registerCommercialSample(
  input: {
    customerId: string;
    quantityUnits: number;
    productId?: string;
    lotId?: string;
    feedback?: string | null;
    deliveredAt?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role === "SOCIO") {
    throw new DomainError(
      "Los socios no pueden registrar muestras comerciales desde bodega central.",
      403,
      "FORBIDDEN"
    );
  }

  return withTransaction(async (client) => {
    const cRes = await query<{
      id: string;
      commercial_name: string;
      pipeline_stage: PipelineStage;
    }>(
      "SELECT id, commercial_name, pipeline_stage FROM customers WHERE id = $1 LIMIT 1",
      [input.customerId],
      client
    );
    const customer = cRes.rows[0];
    if (!customer) {
      throw new DomainError("Cliente o prospecto no encontrado.", 404, "CUSTOMER_NOT_FOUND");
    }

    const { productId, lotId, unitWeightGrams } =
      await resolveDefaultProductAndLot(input.productId, input.lotId, client);

    const movement = await recordInventoryMovement(
      {
        productId,
        lotId,
        movementType: "MUESTRA_COMERCIAL",
        quantityUnits: input.quantityUnits,
        fromLocationCode: "BODEGA_CENTRAL",
        toLocationCode: "MUESTRAS_Y_REGALOS",
        reason: `Muestra comercial para ${customer.commercial_name}`,
        observations: input.feedback ?? null,
        referenceType: "SAMPLE",
      },
      actor,
      client
    );

    const sampleCode = generateSampleCode();
    const weightKg = unitsToKg(input.quantityUnits, unitWeightGrams);
    const deliveredAt = input.deliveredAt
      ? new Date(input.deliveredAt).toISOString()
      : new Date().toISOString();

    const sampleRes = await query<{ id: string }>(
      `INSERT INTO commercial_samples (
         sample_code, customer_id, product_id, lot_id,
         quantity_units, weight_kg, delivered_at, feedback,
         movement_id, responsible_user_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        sampleCode,
        customer.id,
        productId,
        lotId,
        input.quantityUnits,
        weightKg,
        deliveredAt,
        input.feedback?.trim() || null,
        movement.movementId,
        actor.id,
      ],
      client
    );

    if (
      customer.pipeline_stage === "PROSPECTO" ||
      customer.pipeline_stage === "CONTACTADO"
    ) {
      await query(
        `UPDATE customers
         SET pipeline_stage = 'MUESTRA_ENTREGADA', updated_at = NOW()
         WHERE id = $1`,
        [customer.id],
        client
      );
    }

    return {
      id: sampleRes.rows[0].id,
      sampleCode,
      customerId: customer.id,
      customerName: customer.commercial_name,
      quantityUnits: input.quantityUnits,
      weightKg,
      movement,
    };
  });
}

export async function listCommercialSamples() {
  const res = await query<{
    id: string;
    sample_code: string;
    customer_id: string;
    customer_name: string;
    pipeline_stage: string;
    lot_code: string;
    quantity_units: number;
    weight_kg: string;
    delivered_at: Date;
    feedback: string | null;
    converted_to_sale_id: string | null;
    responsible_name: string | null;
  }>(
    `SELECT
       cs.id, cs.sample_code, cs.customer_id,
       c.commercial_name AS customer_name, c.pipeline_stage,
       l.lot_code, cs.quantity_units, cs.weight_kg,
       cs.delivered_at, cs.feedback, cs.converted_to_sale_id,
       u.name AS responsible_name
     FROM commercial_samples cs
     INNER JOIN customers c ON c.id = cs.customer_id
     INNER JOIN inventory_lots l ON l.id = cs.lot_id
     LEFT JOIN users u ON u.id = cs.responsible_user_id
     ORDER BY cs.delivered_at DESC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    sampleCode: r.sample_code,
    customerId: r.customer_id,
    customerName: r.customer_name,
    pipelineStage: r.pipeline_stage,
    lotCode: r.lot_code,
    quantityUnits: r.quantity_units,
    weightKg: Number(r.weight_kg),
    deliveredAt: r.delivered_at.toISOString(),
    feedback: r.feedback,
    converted: Boolean(r.converted_to_sale_id),
    convertedToSaleId: r.converted_to_sale_id,
    responsibleName: r.responsible_name,
  }));
}
