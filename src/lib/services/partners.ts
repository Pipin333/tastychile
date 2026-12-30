import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { logAudit, type SessionUser, type UserRole } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { roundMoney, unitsToKg } from "@/lib/money";
import {
  recordInventoryMovement,
  resolveDefaultProductAndLot,
} from "./inventory";

function generateCode(prefix: string): string {
  const ts = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export interface PartnerCardDTO {
  id: string;
  userId: string | null;
  linkedUserEmail: string | null;
  linkedUserRole: UserRole | null;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  locationId: string | null;
  locationCode: string | null;
  isActive: boolean;
  receivedUnits: number;
  receivedKg: number;
  returnedUnits: number;
  returnedKg: number;
  soldUnits: number;
  soldKg: number;
  availableUnits: number;
  availableKg: number;
  sharedPoolUnits: number;
  sharedPoolKg: number;
  collectedClp: number;
  settledClp: number;
  pendingSettlementClp: number;
}

export interface ConsignmentRecordDTO {
  id: string;
  consignmentCode: string;
  productId: string;
  lotId: string;
  lotCode: string;
  partnerId: string | null;
  partnerName: string | null;
  isJointDelivery: boolean;
  jointPartnerIds: string[];
  jointPartnerNames: string[];
  destinationLocationId: string;
  destinationLocationCode: string;
  quantityUnits: number;
  weightKg: number;
  allocatedUnits: number;
  unallocatedUnits: number;
  status: string;
  reason: string;
  observations: string | null;
  deliveredAt: string;
}

export interface SettlementRecordDTO {
  id: string;
  settlementCode: string;
  partnerId: string;
  partnerName: string;
  amountClp: number;
  paymentMethod: string;
  referenceNumber: string | null;
  settlementDate: string;
  status: string;
  notes: string | null;
  registeredByName: string | null;
}

/**
 * Lists partners with real-time inventory, sales, and settlement balances.
 * Enforces strict backend RBAC: SOCIO users can ONLY view their own partner record.
 */
export async function listPartners(actor: SessionUser): Promise<{
  partners: PartnerCardDTO[];
  jointConsignments: ConsignmentRecordDTO[];
  recentConsignments: ConsignmentRecordDTO[];
  totalConsignmentUnits: number;
  totalConsignmentKg: number;
  warehouseAvailableUnits: number | null;
  warehouseAvailableKg: number | null;
}> {
  const filterByPartnerId =
    actor.role === "SOCIO" ? actor.partnerId || "00000000-0000-0000-0000-000000000000" : null;

  const res = await query<{
    id: string;
    user_id: string | null;
    linked_user_email: string | null;
    linked_user_role: UserRole | null;
    name: string;
    email: string | null;
    phone: string | null;
    notes: string | null;
    location_id: string | null;
    location_code: string | null;
    is_active: boolean;
    direct_received_units: string;
    allocated_received_units: string;
    returned_units: string;
    sold_units: string;
    available_units: string;
    collected_clp: string;
    settled_clp: string;
  }>(
    `SELECT
       p.id,
       p.user_id,
       u.email AS linked_user_email,
       u.role AS linked_user_role,
       p.name,
       p.email,
       p.phone,
       p.notes,
       p.location_id,
       il.code AS location_code,
       p.is_active,
       COALESCE((
         SELECT SUM(c.quantity_units)
         FROM consignments c
         WHERE c.partner_id = p.id AND c.is_joint_delivery = FALSE
       ), 0) AS direct_received_units,
       COALESCE((
         SELECT SUM(ca.quantity_units)
         FROM consignment_allocations ca
         WHERE ca.partner_id = p.id
       ), 0) AS allocated_received_units,
       COALESCE((
         SELECT SUM(im.quantity_units)
         FROM inventory_movements im
         WHERE im.movement_type = 'DEVOLUCION'
           AND im.from_location_id = p.location_id
       ), 0) AS returned_units,
       COALESCE((
         SELECT SUM(si.quantity_units)
         FROM sales s
         INNER JOIN sale_items si ON si.sale_id = s.id
         WHERE s.partner_id = p.id
           AND s.is_recognized_sale = TRUE
       ), 0) AS sold_units,
       COALESCE((
         SELECT SUM(ib.units)
         FROM inventory_balances ib
         WHERE ib.location_id = p.location_id
       ), 0) AS available_units,
       COALESCE((
         SELECT SUM(s.total_clp)
         FROM sales s
         WHERE s.partner_id = p.id
           AND s.is_recognized_sale = TRUE
       ), 0) AS collected_clp,
       COALESCE((
         SELECT SUM(ps.amount_clp)
         FROM partner_settlements ps
         WHERE ps.partner_id = p.id
           AND ps.status = 'CONFIRMADA'
       ), 0) AS settled_clp
     FROM partners p
     LEFT JOIN users u ON u.id = p.user_id
     LEFT JOIN inventory_locations il ON il.id = p.location_id
     WHERE ($1::uuid IS NULL OR p.id = $1::uuid)
     ORDER BY p.name ASC`,
    [filterByPartnerId]
  );

  // Fetch joint consignments (filtered to those including actor.partnerId when role === SOCIO)
  const consRes = await query<{
    id: string;
    consignment_code: string;
    product_id: string;
    lot_id: string;
    lot_code: string;
    partner_id: string | null;
    partner_name: string | null;
    is_joint_delivery: boolean;
    joint_partner_ids: string[];
    destination_location_id: string;
    destination_location_code: string;
    quantity_units: number;
    weight_kg: string;
    allocated_units: number;
    status: string;
    reason: string;
    observations: string | null;
    delivered_at: Date;
    pool_available_units: string;
  }>(
    `SELECT
       c.id,
       c.consignment_code,
       c.product_id,
       c.lot_id,
       l.lot_code,
       c.partner_id,
       p.name AS partner_name,
       c.is_joint_delivery,
       c.joint_partner_ids,
       c.destination_location_id,
       il.code AS destination_location_code,
       c.quantity_units,
       c.weight_kg,
       c.allocated_units,
       c.status,
       c.reason,
       c.observations,
       c.delivered_at,
       COALESCE((
         SELECT SUM(ib.units)
         FROM inventory_balances ib
         WHERE ib.location_id = c.destination_location_id
       ), 0) AS pool_available_units
     FROM consignments c
     INNER JOIN inventory_lots l ON l.id = c.lot_id
     INNER JOIN inventory_locations il ON il.id = c.destination_location_id
     LEFT JOIN partners p ON p.id = c.partner_id
     WHERE c.is_joint_delivery = TRUE
       AND ($1::uuid IS NULL OR $1::uuid = ANY(c.joint_partner_ids))
     ORDER BY c.delivered_at DESC`,
    [filterByPartnerId]
  );

  // Resolve partner names for joint deliveries
  const allPartnerNamesRes = await query<{ id: string; name: string }>(
    "SELECT id, name FROM partners"
  );
  const partnerNameMap = new Map(
    allPartnerNamesRes.rows.map((r) => [r.id, r.name])
  );

  // Compute remaining shared pool units per location
  const poolBalanceByPartner = new Map<string, number>();
  const countedPoolLocations = new Set<string>();
  let jointPoolTotalUnits = 0;

  const jointConsignments: ConsignmentRecordDTO[] = consRes.rows.map((c) => {
    const poolUnits = Number(c.pool_available_units);
    if (!countedPoolLocations.has(c.destination_location_id)) {
      countedPoolLocations.add(c.destination_location_id);
      jointPoolTotalUnits += poolUnits;
      for (const pid of c.joint_partner_ids) {
        poolBalanceByPartner.set(
          pid,
          (poolBalanceByPartner.get(pid) ?? 0) + poolUnits
        );
      }
    }

    return {
      id: c.id,
      consignmentCode: c.consignment_code,
      productId: c.product_id,
      lotId: c.lot_id,
      lotCode: c.lot_code,
      partnerId: c.partner_id,
      partnerName: c.partner_name,
      isJointDelivery: c.is_joint_delivery,
      jointPartnerIds: c.joint_partner_ids,
      jointPartnerNames: c.joint_partner_ids.map(
        (pid) => partnerNameMap.get(pid) || pid
      ),
      destinationLocationId: c.destination_location_id,
      destinationLocationCode: c.destination_location_code,
      quantityUnits: c.quantity_units,
      weightKg: Number(c.weight_kg),
      allocatedUnits: c.allocated_units,
      unallocatedUnits: Math.max(0, c.quantity_units - c.allocated_units),
      status: c.status,
      reason: c.reason,
      observations: c.observations,
      deliveredAt: c.delivered_at.toISOString(),
    };
  });

  let dedicatedUnitsSum = 0;
  const partners: PartnerCardDTO[] = res.rows.map((r) => {
    const receivedUnits =
      Number(r.direct_received_units) + Number(r.allocated_received_units);
    const returnedUnits = Number(r.returned_units);
    const soldUnits = Number(r.sold_units);
    const availableUnits = Number(r.available_units);
    const sharedPoolUnits = poolBalanceByPartner.get(r.id) ?? 0;
    const collectedClp = roundMoney(r.collected_clp);
    const settledClp = roundMoney(r.settled_clp);
    const pendingSettlementClp = roundMoney(collectedClp - settledClp);

    dedicatedUnitsSum += availableUnits;

    return {
      id: r.id,
      userId: r.user_id,
      linkedUserEmail: r.linked_user_email,
      linkedUserRole: r.linked_user_role,
      name: r.name,
      email: r.email,
      phone: r.phone,
      notes: r.notes,
      locationId: r.location_id,
      locationCode: r.location_code,
      isActive: r.is_active,
      receivedUnits,
      receivedKg: unitsToKg(receivedUnits),
      returnedUnits,
      returnedKg: unitsToKg(returnedUnits),
      soldUnits,
      soldKg: unitsToKg(soldUnits),
      availableUnits,
      availableKg: unitsToKg(availableUnits),
      sharedPoolUnits,
      sharedPoolKg: unitsToKg(sharedPoolUnits),
      collectedClp,
      settledClp,
      pendingSettlementClp,
    };
  });

  const totalConsignmentUnits = dedicatedUnitsSum + jointPoolTotalUnits;

  // Fetch recent individual + joint consignments (RBAC-scoped for SOCIO)
  const [recentConsRes, warehouseRes] = await Promise.all([
    query<{
      id: string;
      consignment_code: string;
      product_id: string;
      lot_id: string;
      lot_code: string;
      partner_id: string | null;
      partner_name: string | null;
      is_joint_delivery: boolean;
      joint_partner_ids: string[];
      destination_location_id: string;
      destination_location_code: string;
      quantity_units: number;
      weight_kg: string;
      allocated_units: number;
      status: string;
      reason: string;
      observations: string | null;
      delivered_at: Date;
    }>(
      `SELECT
         c.id,
         c.consignment_code,
         c.product_id,
         c.lot_id,
         l.lot_code,
         c.partner_id,
         p.name AS partner_name,
         c.is_joint_delivery,
         c.joint_partner_ids,
         c.destination_location_id,
         il.code AS destination_location_code,
         c.quantity_units,
         c.weight_kg,
         c.allocated_units,
         c.status,
         c.reason,
         c.observations,
         c.delivered_at
       FROM consignments c
       INNER JOIN inventory_lots l ON l.id = c.lot_id
       INNER JOIN inventory_locations il ON il.id = c.destination_location_id
       LEFT JOIN partners p ON p.id = c.partner_id
       WHERE ($1::uuid IS NULL OR c.partner_id = $1::uuid OR $1::uuid = ANY(c.joint_partner_ids))
       ORDER BY c.delivered_at DESC
       LIMIT 40`,
      [filterByPartnerId]
    ),
    actor.role === "ADMIN"
      ? query<{ units: string }>(
          `SELECT COALESCE(SUM(ib.units), 0) AS units
           FROM inventory_balances ib
           INNER JOIN inventory_locations il ON il.id = ib.location_id
           WHERE il.code = 'BODEGA_CENTRAL'`
        )
      : Promise.resolve(null),
  ]);

  const recentConsignments: ConsignmentRecordDTO[] = recentConsRes.rows.map((c) => ({
    id: c.id,
    consignmentCode: c.consignment_code,
    productId: c.product_id,
    lotId: c.lot_id,
    lotCode: c.lot_code,
    partnerId: c.partner_id,
    partnerName: c.partner_name,
    isJointDelivery: c.is_joint_delivery,
    jointPartnerIds: c.joint_partner_ids,
    jointPartnerNames: c.joint_partner_ids.map(
      (pid) => partnerNameMap.get(pid) || pid
    ),
    destinationLocationId: c.destination_location_id,
    destinationLocationCode: c.destination_location_code,
    quantityUnits: c.quantity_units,
    weightKg: Number(c.weight_kg),
    allocatedUnits: c.allocated_units,
    unallocatedUnits: Math.max(0, c.quantity_units - c.allocated_units),
    status: c.status,
    reason: c.reason,
    observations: c.observations,
    deliveredAt: c.delivered_at.toISOString(),
  }));

  const warehouseAvailableUnits =
    warehouseRes !== null ? Number(warehouseRes.rows[0]?.units ?? 0) : null;

  return {
    partners,
    jointConsignments,
    recentConsignments,
    totalConsignmentUnits,
    totalConsignmentKg: unitsToKg(totalConsignmentUnits),
    warehouseAvailableUnits,
    warehouseAvailableKg:
      warehouseAvailableUnits !== null ? unitsToKg(warehouseAvailableUnits) : null,
  };
}

/**
 * Fetches full detail and history for a single partner, enforcing strict SOCIO isolation.
 */
export async function getPartnerDetail(partnerId: string, actor: SessionUser) {
  if (actor.role === "SOCIO" && actor.partnerId !== partnerId) {
    await logAudit({
      user: actor,
      action: "AUTH_FORBIDDEN",
      entityType: "PARTNER",
      entityId: partnerId,
      metadata: { reason: "Socio attempted to access another partner's data" },
    }).catch(() => {});
    throw new DomainError(
      "No tienes permisos para consultar el inventario o saldos de otro socio.",
      403,
      "FORBIDDEN_PARTNER_ACCESS"
    );
  }

  const list = await listPartners(
    actor.role === "SOCIO"
      ? actor
      : { ...actor, role: "ADMIN" }
  );
  const partner = list.partners.find((p) => p.id === partnerId);
  if (!partner) {
    throw new DomainError("Socio no encontrado.", 404, "PARTNER_NOT_FOUND");
  }

  const [consignmentsRes, settlementsRes, salesRes] = await Promise.all([
    query<{
      id: string;
      consignment_code: string;
      is_joint_delivery: boolean;
      quantity_units: number;
      weight_kg: string;
      allocated_units: number;
      status: string;
      reason: string;
      observations: string | null;
      delivered_at: Date;
    }>(
      `SELECT id, consignment_code, is_joint_delivery, quantity_units, weight_kg,
              allocated_units, status, reason, observations, delivered_at
       FROM consignments
       WHERE partner_id = $1 OR $1::uuid = ANY(joint_partner_ids)
       ORDER BY delivered_at DESC`,
      [partnerId]
    ),
    query<{
      id: string;
      settlement_code: string;
      amount_clp: string;
      payment_method: string;
      reference_number: string | null;
      settlement_date: Date;
      status: string;
      notes: string | null;
      registered_by_name: string | null;
    }>(
      `SELECT ps.id, ps.settlement_code, ps.amount_clp, ps.payment_method,
              ps.reference_number, ps.settlement_date, ps.status, ps.notes,
              u.name AS registered_by_name
       FROM partner_settlements ps
       LEFT JOIN users u ON u.id = ps.registered_by
       WHERE ps.partner_id = $1
       ORDER BY ps.settlement_date DESC`,
      [partnerId]
    ),
    query<{
      id: string;
      operation_number: string;
      customer_name_snapshot: string;
      status: string;
      is_recognized_sale: boolean;
      total_clp: string;
      payment_method: string;
      sale_date: Date;
      total_units: string;
    }>(
      `SELECT s.id, s.operation_number, s.customer_name_snapshot, s.status,
              s.is_recognized_sale, s.total_clp, s.payment_method, s.sale_date,
              COALESCE(SUM(si.quantity_units), 0) AS total_units
       FROM sales s
       LEFT JOIN sale_items si ON si.sale_id = s.id
       WHERE s.partner_id = $1
       GROUP BY s.id
       ORDER BY s.sale_date DESC`,
      [partnerId]
    ),
  ]);

  return {
    partner,
    consignments: consignmentsRes.rows.map((c) => ({
      id: c.id,
      consignmentCode: c.consignment_code,
      isJointDelivery: c.is_joint_delivery,
      quantityUnits: c.quantity_units,
      weightKg: Number(c.weight_kg),
      allocatedUnits: c.allocated_units,
      status: c.status,
      reason: c.reason,
      observations: c.observations,
      deliveredAt: c.delivered_at.toISOString(),
    })),
    settlements: settlementsRes.rows.map((s) => ({
      id: s.id,
      settlementCode: s.settlement_code,
      partnerId,
      partnerName: partner.name,
      amountClp: roundMoney(s.amount_clp),
      paymentMethod: s.payment_method,
      referenceNumber: s.reference_number,
      settlementDate: s.settlement_date.toISOString(),
      status: s.status,
      notes: s.notes,
      registeredByName: s.registered_by_name,
    })),
    sales: salesRes.rows.map((s) => ({
      id: s.id,
      operationNumber: s.operation_number,
      customerName: s.customer_name_snapshot,
      status: s.status,
      isRecognizedSale: s.is_recognized_sale,
      totalClp: roundMoney(s.total_clp),
      paymentMethod: s.payment_method,
      saleDate: s.sale_date.toISOString(),
      units: Number(s.total_units),
      weightKg: unitsToKg(Number(s.total_units)),
    })),
  };
}

/**
 * Registers a consignment delivery from BODEGA_CENTRAL to an individual partner
 * OR jointly to multiple partners (without fabricating an individual split).
 * IMPORTANT: Never counts as a recognized sale.
 */
export async function deliverConsignment(
  input: {
    partnerId?: string | null;
    jointPartnerIds?: string[];
    quantityUnits: number;
    productId?: string;
    lotId?: string;
    reason?: string;
    observations?: string | null;
    idempotencyKey?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede registrar entregas en consignación a socios.",
      403,
      "FORBIDDEN"
    );
  }

  const isJoint = Boolean(
    !input.partnerId && input.jointPartnerIds && input.jointPartnerIds.length > 0
  );

  if (!isJoint && !input.partnerId) {
    throw new DomainError(
      "Debe seleccionar un socio destinatario o un grupo de socios para la entrega.",
      400,
      "PARTNER_REQUIRED"
    );
  }

  return withTransaction(async (client) => {
    const { productId, lotId, unitWeightGrams } =
      await resolveDefaultProductAndLot(input.productId, input.lotId, client);

    let destinationLocationId: string;
    let jointIds: string[] = [];

    if (isJoint) {
      jointIds = Array.from(new Set(input.jointPartnerIds!));
      const pRes = await query<{ id: string; name: string }>(
        "SELECT id, name FROM partners WHERE id = ANY($1::uuid[]) ORDER BY name ASC",
        [jointIds],
        client
      );
      if (pRes.rows.length !== jointIds.length) {
        throw new DomainError(
          "Uno o más socios seleccionados no existen.",
          404,
          "PARTNER_NOT_FOUND"
        );
      }

      const poolCode =
        "CONSIGNACION_CONJUNTA_" +
        pRes.rows
          .map((p) =>
            p.name
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .toUpperCase()
              .replace(/[^A-Z0-9]+/g, "_")
          )
          .join("_");
      const poolName = `Consignación Conjunta ${pRes.rows.map((p) => p.name).join(" y ")} (Por asignar)`;

      const existingPool = await query<{ id: string }>(
        "SELECT id FROM inventory_locations WHERE code = $1 LIMIT 1",
        [poolCode],
        client
      );
      if (existingPool.rows[0]) {
        destinationLocationId = existingPool.rows[0].id;
      } else {
        const createdPool = await query<{ id: string }>(
          `INSERT INTO inventory_locations (code, name, location_type, is_shared_pool)
           VALUES ($1, $2, 'PARTNER_CONSIGNMENT', TRUE)
           RETURNING id`,
          [poolCode, poolName],
          client
        );
        destinationLocationId = createdPool.rows[0].id;
      }
    } else {
      const pRes = await query<{ id: string; location_id: string | null }>(
        "SELECT id, location_id FROM partners WHERE id = $1 LIMIT 1",
        [input.partnerId],
        client
      );
      if (!pRes.rows[0] || !pRes.rows[0].location_id) {
        throw new DomainError(
          "Socio o ubicación de consignación no encontrada.",
          404,
          "PARTNER_NOT_FOUND"
        );
      }
      destinationLocationId = pRes.rows[0].location_id;
    }

    const reason = input.reason?.trim() || "Comercialización";
    const movement = await recordInventoryMovement(
      {
        productId,
        lotId,
        movementType: "ENTREGA_SOCIO",
        quantityUnits: input.quantityUnits,
        fromLocationCode: "BODEGA_CENTRAL",
        toLocationId: destinationLocationId,
        reason,
        observations: input.observations ?? null,
        referenceType: "CONSIGNMENT",
        idempotencyKey: input.idempotencyKey ?? null,
      },
      actor,
      client
    );

    const consignmentCode = generateCode("CONS");
    const weightKg = unitsToKg(input.quantityUnits, unitWeightGrams);

    const inserted = await query<{ id: string; consignment_code: string }>(
      `INSERT INTO consignments (
         consignment_code, product_id, lot_id, partner_id,
         destination_location_id, is_joint_delivery, joint_partner_ids,
         quantity_units, weight_kg, allocated_units, status,
         reason, observations, created_by, movement_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::uuid[], $8, $9, $10, 'PENDIENTE_RENDICION', $11, $12, $13, $14)
       RETURNING id, consignment_code`,
      [
        consignmentCode,
        productId,
        lotId,
        isJoint ? null : input.partnerId,
        destinationLocationId,
        isJoint,
        jointIds,
        input.quantityUnits,
        weightKg,
        isJoint ? 0 : input.quantityUnits,
        reason,
        input.observations?.trim() || null,
        actor.id,
        movement.movementId,
      ],
      client
    );

    return {
      consignmentId: inserted.rows[0].id,
      consignmentCode: inserted.rows[0].consignment_code,
      isJointDelivery: isJoint,
      quantityUnits: input.quantityUnits,
      weightKg,
      movement,
    };
  });
}

/**
 * Allocates units from a joint unallocated consignment (e.g. Diego & Karen 3 kg)
 * to an individual partner's dedicated consignment location subsequently.
 */
export async function allocateJointConsignment(
  input: {
    consignmentId: string;
    partnerId: string;
    quantityUnits: number;
    notes?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede asignar entregas conjuntas a socios individuales.",
      403,
      "FORBIDDEN"
    );
  }

  return withTransaction(async (client) => {
    const consRes = await query<{
      id: string;
      consignment_code: string;
      product_id: string;
      lot_id: string;
      destination_location_id: string;
      is_joint_delivery: boolean;
      joint_partner_ids: string[];
      quantity_units: number;
      allocated_units: number;
    }>(
      `SELECT id, consignment_code, product_id, lot_id, destination_location_id,
              is_joint_delivery, joint_partner_ids, quantity_units, allocated_units
       FROM consignments
       WHERE id = $1
       FOR UPDATE`,
      [input.consignmentId],
      client
    );

    const cons = consRes.rows[0];
    if (!cons) {
      throw new DomainError("Consignación no encontrada.", 404, "CONSIGNMENT_NOT_FOUND");
    }
    if (!cons.is_joint_delivery) {
      throw new DomainError(
        "Esta consignación ya pertenece a un socio individual.",
        400,
        "NOT_JOINT_CONSIGNMENT"
      );
    }

    const remainingUnallocated = cons.quantity_units - cons.allocated_units;
    if (input.quantityUnits <= 0 || input.quantityUnits > remainingUnallocated) {
      throw new DomainError(
        `Cantidad inválida para asignar. Disponible sin asignar en ${cons.consignment_code}: ${remainingUnallocated} bolsas.`,
        400,
        "EXCEEDS_UNALLOCATED_UNITS"
      );
    }

    const partnerRes = await query<{
      id: string;
      name: string;
      location_id: string | null;
    }>(
      "SELECT id, name, location_id FROM partners WHERE id = $1 LIMIT 1",
      [input.partnerId],
      client
    );
    const partner = partnerRes.rows[0];
    if (!partner || !partner.location_id) {
      throw new DomainError("Socio destinatario no encontrado.", 404, "PARTNER_NOT_FOUND");
    }

    const movement = await recordInventoryMovement(
      {
        productId: cons.product_id,
        lotId: cons.lot_id,
        movementType: "ASIGNACION_SOCIO",
        quantityUnits: input.quantityUnits,
        fromLocationId: cons.destination_location_id,
        toLocationId: partner.location_id,
        reason: `Asignación individual a ${partner.name} desde ${cons.consignment_code}`,
        observations: input.notes ?? null,
        referenceType: "CONSIGNMENT",
        referenceId: cons.id,
      },
      actor,
      client
    );

    const weightKg = unitsToKg(input.quantityUnits);

    await query(
      `INSERT INTO consignment_allocations (
         consignment_id, partner_id, quantity_units, weight_kg,
         movement_id, allocated_by, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        cons.id,
        partner.id,
        input.quantityUnits,
        weightKg,
        movement.movementId,
        actor.id,
        input.notes?.trim() || null,
      ],
      client
    );

    const newAllocated = cons.allocated_units + input.quantityUnits;
    await query(
      `UPDATE consignments
       SET allocated_units = $1, updated_at = NOW()
       WHERE id = $2`,
      [newAllocated, cons.id],
      client
    );

    return {
      consignmentId: cons.id,
      partnerId: partner.id,
      partnerName: partner.name,
      quantityUnits: input.quantityUnits,
      weightKg,
      remainingUnallocated: cons.quantity_units - newAllocated,
      movement,
    };
  });
}

/**
 * Registers a partner settlement (rendición de dinero) and reconciles partner balance.
 */
export async function registerPartnerSettlement(
  input: {
    partnerId: string;
    amountClp: number;
    paymentMethod: "TRANSFERENCIA" | "EFECTIVO" | "TARJETA" | "OTRO";
    referenceNumber?: string | null;
    settlementDate?: string | null;
    notes?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role === "OPERADOR") {
    throw new DomainError(
      "Los operadores no tienen permisos para registrar rendiciones de socios.",
      403,
      "FORBIDDEN"
    );
  }

  if (actor.role === "SOCIO") {
    if (!actor.canRegisterSettlements) {
      throw new DomainError(
        "Tu cuenta de socio no está autorizada para registrar rendiciones directamente.",
        403,
        "SETTLEMENT_NOT_AUTHORIZED"
      );
    }
    if (actor.partnerId !== input.partnerId) {
      throw new DomainError(
        "Solo puedes registrar rendiciones correspondientes a tu propia cuenta.",
        403,
        "FORBIDDEN_PARTNER_ACCESS"
      );
    }
  }

  const amountClp = roundMoney(input.amountClp);
  if (!Number.isFinite(amountClp) || amountClp <= 0) {
    throw new DomainError(
      "El monto de la rendición debe ser mayor a $0 CLP.",
      400,
      "INVALID_AMOUNT"
    );
  }

  return withTransaction(async (client) => {
    const partnerRes = await query<{ id: string; name: string }>(
      "SELECT id, name FROM partners WHERE id = $1 LIMIT 1",
      [input.partnerId],
      client
    );
    const partner = partnerRes.rows[0];
    if (!partner) {
      throw new DomainError("Socio no encontrado.", 404, "PARTNER_NOT_FOUND");
    }

    const settlementCode = generateCode("REND");
    const status = actor.role === "ADMIN" ? "CONFIRMADA" : "CONFIRMADA";
    const settlementDate = input.settlementDate
      ? new Date(input.settlementDate).toISOString()
      : new Date().toISOString();

    const res = await query<{ id: string; settlement_code: string }>(
      `INSERT INTO partner_settlements (
         settlement_code, partner_id, amount_clp, payment_method,
         reference_number, settlement_date, status, notes,
         registered_by, verified_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, settlement_code`,
      [
        settlementCode,
        partner.id,
        amountClp,
        input.paymentMethod,
        input.referenceNumber?.trim() || null,
        settlementDate,
        status,
        input.notes?.trim() || null,
        actor.id,
        actor.role === "ADMIN" ? actor.id : null,
      ],
      client
    );

    // Compute updated balance
    const balRes = await query<{
      collected_clp: string;
      settled_clp: string;
    }>(
      `SELECT
         COALESCE((SELECT SUM(total_clp) FROM sales WHERE partner_id = $1 AND is_recognized_sale = TRUE), 0) AS collected_clp,
         COALESCE((SELECT SUM(amount_clp) FROM partner_settlements WHERE partner_id = $1 AND status = 'CONFIRMADA'), 0) AS settled_clp`,
      [partner.id],
      client
    );

    const collectedClp = roundMoney(balRes.rows[0].collected_clp);
    const settledClp = roundMoney(balRes.rows[0].settled_clp);
    const pendingSettlementClp = roundMoney(collectedClp - settledClp);

    await logAudit(
      {
        user: actor,
        action: "SETTLEMENT_CREATE",
        entityType: "PARTNER_SETTLEMENT",
        entityId: res.rows[0].id,
        afterData: {
          settlementCode: res.rows[0].settlement_code,
          partnerId: partner.id,
          partnerName: partner.name,
          amountClp,
          paymentMethod: input.paymentMethod,
          pendingAfterClp: pendingSettlementClp,
        },
      },
      client
    );

    return {
      id: res.rows[0].id,
      settlementCode: res.rows[0].settlement_code,
      partnerId: partner.id,
      partnerName: partner.name,
      amountClp,
      paymentMethod: input.paymentMethod,
      collectedClp,
      settledClp,
      pendingSettlementClp,
    };
  });
}

/**
 * Lists settlements across all partners (ADMIN) or strictly own settlements (SOCIO).
 */
export async function listSettlements(
  actor: SessionUser
): Promise<SettlementRecordDTO[]> {
  if (actor.role === "OPERADOR") {
    throw new DomainError(
      "Los operadores no tienen acceso a las rendiciones financieras de socios.",
      403,
      "FORBIDDEN"
    );
  }

  const filterPartnerId =
    actor.role === "SOCIO"
      ? actor.partnerId || "00000000-0000-0000-0000-000000000000"
      : null;

  const res = await query<{
    id: string;
    settlement_code: string;
    partner_id: string;
    partner_name: string;
    amount_clp: string;
    payment_method: string;
    reference_number: string | null;
    settlement_date: Date;
    status: string;
    notes: string | null;
    registered_by_name: string | null;
  }>(
    `SELECT
       ps.id,
       ps.settlement_code,
       ps.partner_id,
       p.name AS partner_name,
       ps.amount_clp,
       ps.payment_method,
       ps.reference_number,
       ps.settlement_date,
       ps.status,
       ps.notes,
       u.name AS registered_by_name
     FROM partner_settlements ps
     INNER JOIN partners p ON p.id = ps.partner_id
     LEFT JOIN users u ON u.id = ps.registered_by
     WHERE ($1::uuid IS NULL OR ps.partner_id = $1::uuid)
     ORDER BY ps.settlement_date DESC, ps.created_at DESC`,
    [filterPartnerId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    settlementCode: r.settlement_code,
    partnerId: r.partner_id,
    partnerName: r.partner_name,
    amountClp: roundMoney(r.amount_clp),
    paymentMethod: r.payment_method,
    referenceNumber: r.reference_number,
    settlementDate: r.settlement_date.toISOString(),
    status: r.status,
    notes: r.notes,
    registeredByName: r.registered_by_name,
  }));
}

/**
 * Returns unsold consignment bags from a partner back into BODEGA_CENTRAL.
 */
export async function returnPartnerInventory(
  input: {
    partnerId: string;
    quantityUnits: number;
    lotId?: string;
    reason?: string;
    observations?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede recepcionar devoluciones de socios a bodega.",
      403,
      "FORBIDDEN"
    );
  }

  return withTransaction(async (client) => {
    const pRes = await query<{ id: string; name: string; location_id: string | null }>(
      "SELECT id, name, location_id FROM partners WHERE id = $1 LIMIT 1",
      [input.partnerId],
      client
    );
    const partner = pRes.rows[0];
    if (!partner || !partner.location_id) {
      throw new DomainError("Socio no encontrado.", 404, "PARTNER_NOT_FOUND");
    }

    const movement = await recordInventoryMovement(
      {
        lotId: input.lotId,
        movementType: "DEVOLUCION",
        quantityUnits: input.quantityUnits,
        fromLocationId: partner.location_id,
        toLocationCode: "BODEGA_CENTRAL",
        reason: input.reason?.trim() || `Devolución de consignación de ${partner.name}`,
        observations: input.observations ?? null,
        referenceType: "CONSIGNMENT",
      },
      actor,
      client
    );

    return {
      partnerId: partner.id,
      partnerName: partner.name,
      movement,
    };
  });
}

export interface CreatePartnerInput {
  userId?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  promoteOperatorToSocio?: boolean;
  canRegisterSettlements?: boolean;
}

export interface CreatedPartnerDTO {
  id: string;
  userId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  locationId: string;
  locationCode: string;
  linkedUserRole: UserRole | null;
}

async function generateUniquePartnerLocationCode(
  partnerName: string,
  client: PoolClient
): Promise<string> {
  const slug = partnerName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

  const baseCode = `SOCIO_${slug || "COMERCIAL"}`;

  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = attempt === 0 ? baseCode : `${baseCode}_${attempt + 1}`;
    const existing = await query<{ id: string }>(
      "SELECT id FROM inventory_locations WHERE code = $1 LIMIT 1",
      [candidate],
      client
    );
    if (!existing.rows[0]) {
      return candidate;
    }
  }

  return `${baseCode}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

/**
 * Transactional helper that creates a partner ficha + dedicated PARTNER_CONSIGNMENT
 * inventory location, optionally linked to an existing user account.
 * Never downgrades an ADMIN account when linking an admin user as a partner.
 */
export async function createPartnerInTx(
  input: CreatePartnerInput,
  actor: SessionUser,
  client: PoolClient
): Promise<CreatedPartnerDTO> {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede crear fichas de socios comercializadores.",
      403,
      "FORBIDDEN"
    );
  }

  let resolvedUserId: string | null = input.userId ?? null;
  let resolvedName = input.name?.trim() || "";
  let resolvedEmail: string | null =
    input.email !== undefined ? input.email?.trim() || null : null;
  let resolvedPhone: string | null =
    input.phone !== undefined ? input.phone?.trim() || null : null;
  let linkedUserRole: UserRole | null = null;
  let promotedToSocio = false;

  if (resolvedUserId) {
    const uRes = await query<{
      id: string;
      email: string;
      name: string;
      role: UserRole;
      phone: string | null;
      is_active: boolean;
      can_register_settlements: boolean;
    }>(
      `SELECT id, email, name, role, phone, is_active, can_register_settlements
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [resolvedUserId],
      client
    );
    const existingUser = uRes.rows[0];
    if (!existingUser) {
      throw new DomainError(
        "El usuario seleccionado no existe.",
        404,
        "USER_NOT_FOUND"
      );
    }

    const dupRes = await query<{ id: string; name: string }>(
      "SELECT id, name FROM partners WHERE user_id = $1 LIMIT 1",
      [resolvedUserId],
      client
    );
    if (dupRes.rows[0]) {
      throw new DomainError(
        `El usuario ${existingUser.name} ya está vinculado a la ficha de socio "${dupRes.rows[0].name}".`,
        409,
        "USER_ALREADY_LINKED_TO_PARTNER"
      );
    }

    if (!resolvedName) resolvedName = existingUser.name.trim();
    if (input.email === undefined) resolvedEmail = existingUser.email;
    if (input.phone === undefined) resolvedPhone = existingUser.phone;
    linkedUserRole = existingUser.role;

    // Never downgrade an ADMIN account; only optionally promote OPERADOR -> SOCIO
    if (existingUser.role === "OPERADOR" && input.promoteOperatorToSocio) {
      const nextCanSettle =
        input.canRegisterSettlements !== undefined
          ? Boolean(input.canRegisterSettlements)
          : true;
      await query(
        `UPDATE users
         SET role = 'SOCIO',
             can_register_settlements = $1,
             updated_at = NOW()
         WHERE id = $2`,
        [nextCanSettle, existingUser.id],
        client
      );
      linkedUserRole = "SOCIO";
      promotedToSocio = true;
    } else if (
      existingUser.role === "SOCIO" &&
      input.canRegisterSettlements !== undefined
    ) {
      await query(
        `UPDATE users
         SET can_register_settlements = $1,
             updated_at = NOW()
         WHERE id = $2`,
        [Boolean(input.canRegisterSettlements), existingUser.id],
        client
      );
    }
  } else {
    resolvedUserId = null;
  }

  if (resolvedName.length < 2) {
    throw new DomainError(
      "Debes ingresar un nombre válido (al menos 2 caracteres) para el socio.",
      400,
      "INVALID_PARTNER_NAME"
    );
  }

  const resolvedNotes =
    input.notes?.trim() || "Socio comercializador de Selva Alta Roasters.";
  const locationCode = await generateUniquePartnerLocationCode(
    resolvedName,
    client
  );

  const locRes = await query<{ id: string }>(
    `INSERT INTO inventory_locations (code, name, location_type, is_shared_pool)
     VALUES ($1, $2, 'PARTNER_CONSIGNMENT', FALSE)
     RETURNING id`,
    [locationCode, `Consignación Socio: ${resolvedName}`],
    client
  );
  const locationId = locRes.rows[0].id;

  const partnerRes = await query<{ id: string }>(
    `INSERT INTO partners (user_id, name, email, phone, notes, location_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      resolvedUserId,
      resolvedName,
      resolvedEmail,
      resolvedPhone,
      resolvedNotes,
      locationId,
    ],
    client
  );
  const partnerId = partnerRes.rows[0].id;

  await query(
    "UPDATE inventory_locations SET partner_id = $1 WHERE id = $2",
    [partnerId, locationId],
    client
  );

  await logAudit(
    {
      user: actor,
      action: "PARTNER_CREATE",
      entityType: "PARTNER",
      entityId: partnerId,
      afterData: {
        name: resolvedName,
        email: resolvedEmail,
        phone: resolvedPhone,
        userId: resolvedUserId,
        locationCode,
        linkedUserRole,
        promotedToSocio,
      },
    },
    client
  );

  return {
    id: partnerId,
    userId: resolvedUserId,
    name: resolvedName,
    email: resolvedEmail,
    phone: resolvedPhone,
    notes: resolvedNotes,
    locationId,
    locationCode,
    linkedUserRole,
  };
}

/**
 * Creates a new partner ficha and dedicated consignment inventory location,
 * either from an existing user account or as a standalone partner profile.
 */
export async function createPartner(
  input: CreatePartnerInput,
  actor: SessionUser
): Promise<CreatedPartnerDTO> {
  return withTransaction((client) => createPartnerInTx(input, actor, client));
}

