import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { query, closePool } from "@/lib/db";
import { seedInitialOperations } from "../scripts/seed";
import type { SessionUser } from "@/lib/auth";
import { getInventorySummary, recordInventoryMovement } from "@/lib/services/inventory";
import {
  createPartner,
  deliverConsignment,
  allocateJointConsignment,
  getPartnerDetail,
  listPartners,
  registerPartnerSettlement,
} from "@/lib/services/partners";
import { createUserAccount, updateUserAccount } from "@/lib/services/users";
import { createSale, listSales, transitionSaleStatus } from "@/lib/services/sales";
import {
  getActivePricing,
  getPricingHistory,
  updatePricingPolicy,
} from "@/lib/services/pricing";
import { getPublicProductOffering } from "@/lib/services/public-catalog";
import { getFinancialOverview, registerLotCost, registerOperationalExpense } from "@/lib/services/finances";
import { getDashboardMetrics } from "@/lib/services/dashboard";
import { createCustomer, registerCommercialSample, listCustomers } from "@/lib/services/crm";
import { buildReportDataset, datasetToCsv, datasetToExcel } from "@/lib/services/reports";
import { createWizardOfOzOrder } from "@/app/actions";
import { DomainError } from "@/lib/domain-errors";

async function resetTestDatabase() {
  await query(`
    DROP TABLE IF EXISTS
      audit_logs,
      sessions,
      pricing_history,
      pricing_policies,
      commercial_samples,
      sale_items,
      sales,
      sales_channels,
      customers,
      partner_settlements,
      consignment_allocations,
      consignments,
      inventory_movements,
      inventory_balances,
      partners,
      inventory_locations,
      lot_costs,
      operational_expenses,
      inventory_lots,
      products,
      users,
      orders,
      b2b_contacts,
      waitlist,
      schema_migrations
    CASCADE;
  `);
}

describe("Selva Alta Roasters ERP — Pruebas de Aceptación (Escenarios A–G)", () => {
  let adminUser: SessionUser;
  let diegoUser: SessionUser;
  let karenUser: SessionUser;
  let diegoPartnerId: string;
  let karenPartnerId: string;
  let productId: string;
  let lotId: string;
  let scenarioCSaleId: string;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      process.env.DATABASE_URL =
        "postgresql://selvaalta:selvaalta_dev_pass@127.0.0.1:5432/selvaalta_test";
    }
    await resetTestDatabase();

    // First verify default seed creates ONLY the single master admin account (felipe@selvaalta.cl)
    const masterSeed = await seedInitialOperations({
      includeInitialConsignment: false,
      adminEmail: "felipe@selvaalta.cl",
      adminPassword: "TestMasterPassword123!",
    });
    const usersAfterDefaultSeed = await query<{ email: string; role: string }>(
      "SELECT email, role FROM users"
    );
    expect(usersAfterDefaultSeed.rows).toEqual([
      { email: "felipe@selvaalta.cl", role: "ADMIN" },
    ]);

    // Seed test partner logins ONLY for RBAC & partner scenarios in the test suite
    const seeded = await seedInitialOperations({
      includeInitialConsignment: false,
      adminEmail: "felipe@selvaalta.cl",
      adminPassword: "TestMasterPassword123!",
      createTestUsers: true,
      diegoPassword: "TestDiegoPassword123!",
      karenPassword: "TestKarenPassword123!",
      operatorPassword: "TestOperatorPassword123!",
    });

    productId = masterSeed.productId;
    lotId = masterSeed.lotId;
    diegoPartnerId = seeded.diego.partnerId;
    karenPartnerId = seeded.karen.partnerId;

    adminUser = {
      id: seeded.adminId,
      email: "felipe@selvaalta.cl",
      name: "Felipe · Administración Maestra",
      role: "ADMIN",
      phone: null,
      isActive: true,
      canRegisterSettlements: true,
      partnerId: null,
      partnerLocationId: null,
    };

    diegoUser = {
      id: seeded.diego.userId!,
      email: "diego@selvaalta.cl",
      name: "Diego",
      role: "SOCIO",
      phone: null,
      isActive: true,
      canRegisterSettlements: true,
      partnerId: seeded.diego.partnerId,
      partnerLocationId: seeded.diego.locationId,
    };

    karenUser = {
      id: seeded.karen.userId!,
      email: "karen@selvaalta.cl",
      name: "Karen",
      role: "SOCIO",
      phone: null,
      isActive: true,
      canRegisterSettlements: true,
      partnerId: seeded.karen.partnerId,
      partnerLocationId: seeded.karen.locationId,
    };
  });

  afterAll(async () => {
    await closePool();
  });

  it("Escenario A: Inventario inicial de 200 kg equivale exactamente a 800 bolsas de 250g y el ledger es inmutable", async () => {
    const summary = await getInventorySummary();

    expect(summary.warehouse.units).toBe(800);
    expect(summary.warehouse.weightKg).toBe(200);
    expect(summary.physicalTotal.units).toBe(800);
    expect(summary.physicalTotal.weightKg).toBe(200);
    expect(summary.sold.units).toBe(0);
    expect(summary.reconciliation.isReconciled).toBe(true);

    // Verify immutability trigger on inventory_movements prevents historical deletion/mutation
    await expect(
      query("DELETE FROM inventory_movements WHERE movement_code = 'MOV-INIT-0001'")
    ).rejects.toThrow(/immutable/i);

    await expect(
      query("UPDATE inventory_movements SET quantity_units = 999 WHERE movement_code = 'MOV-INIT-0001'")
    ).rejects.toThrow(/immutable/i);
  });

  it("Escenario B: Entrega conjunta de 3 kg (12 bolsas) a Diego y Karen sin asumir división ni reconocer venta", async () => {
    const delivery = await deliverConsignment(
      {
        jointPartnerIds: [diegoPartnerId, karenPartnerId],
        quantityUnits: 12,
        reason: "Comercialización",
        observations: "Entrega inicial de 3 kg en total para Diego y Karen.",
      },
      adminUser
    );

    expect(delivery.isJointDelivery).toBe(true);
    expect(delivery.quantityUnits).toBe(12);
    expect(delivery.weightKg).toBe(3);

    const summary = await getInventorySummary();
    expect(summary.warehouse.weightKg).toBe(197);
    expect(summary.warehouse.units).toBe(788);
    expect(summary.partnersConsignment.weightKg).toBe(3);
    expect(summary.partnersConsignment.units).toBe(12);
    expect(summary.physicalTotal.weightKg).toBe(200);
    expect(summary.physicalTotal.units).toBe(800);
    expect(summary.sold.weightKg).toBe(0);
    expect(summary.sold.units).toBe(0);
    expect(summary.reconciliation.isReconciled).toBe(true);

    // Neither partner has fabricated individual allocation yet
    const partnerList = await listPartners(adminUser);
    expect(partnerList.totalConsignmentKg).toBe(3);
    expect(partnerList.jointConsignments[0].unallocatedUnits).toBe(12);

    // Subsequent individual allocation can be recorded without error (allocate 6 to Diego)
    const alloc = await allocateJointConsignment(
      {
        consignmentId: delivery.consignmentId,
        partnerId: diegoPartnerId,
        quantityUnits: 6,
        notes: "Asignación posterior registrada por administración",
      },
      adminUser
    );
    expect(alloc.remainingUnallocated).toBe(6);

    const afterAlloc = await getInventorySummary();
    expect(afterAlloc.warehouse.weightKg).toBe(197);
    expect(afterAlloc.partnersConsignment.weightKg).toBe(3);
    expect(afterAlloc.reconciliation.isReconciled).toBe(true);
  });

  it("Escenario C: Venta de socio de 1 bolsa de 250g descuenta inventario y calcula importe con precio centralizado vigente", async () => {
    const pricing = await getActivePricing();
    expect(pricing.effectivePriceClp).toBe(13990);
    expect(pricing.regularPriceClp).toBe(17990);
    expect(pricing.isPromoEffective).toBe(true);

    const sale = await createSale(
      {
        saleType: "B2C",
        channelCode: "VENTA_SOCIO",
        customerName: "Cliente de Diego",
        status: "PAGADO",
        paymentMethod: "TRANSFERENCIA",
        items: [{ quantityUnits: 1, grind: "Grano Entero" }],
      },
      diegoUser
    );

    scenarioCSaleId = sale.id;
    expect(sale.isRecognizedSale).toBe(true);
    expect(sale.totalClp).toBe(13990);
    expect(sale.items?.[0].unitPriceClp).toBe(13990);

    const summary = await getInventorySummary();
    // Total inventory in partners: 3 kg - 0.25 kg = 2.75 kg (11 bags)
    expect(summary.partnersConsignment.weightKg).toBe(2.75);
    expect(summary.partnersConsignment.units).toBe(11);
    // Physical total: 200 kg - 0.25 kg = 199.75 kg (799 bags)
    expect(summary.physicalTotal.weightKg).toBe(199.75);
    expect(summary.physicalTotal.units).toBe(799);
    // Recognized sold: 1 bag (0.25 kg)
    expect(summary.sold.units).toBe(1);
    expect(summary.sold.weightKg).toBe(0.25);
    expect(summary.reconciliation.isReconciled).toBe(true);

    // Check Diego's pending settlement balance
    const diegoDetail = await getPartnerDetail(diegoPartnerId, diegoUser);
    expect(diegoDetail.partner.soldUnits).toBe(1);
    expect(diegoDetail.partner.collectedClp).toBe(13990);
    expect(diegoDetail.partner.settledClp).toBe(0);
    expect(diegoDetail.partner.pendingSettlementClp).toBe(13990);
  });

  it("Escenario D: Rendición de socio actualiza saldo pendiente, conserva historial y concilia dinero", async () => {
    const settlement = await registerPartnerSettlement(
      {
        partnerId: diegoPartnerId,
        amountClp: 13990,
        paymentMethod: "TRANSFERENCIA",
        referenceNumber: "TRF-001",
        notes: "Rendición primera venta de Diego",
      },
      diegoUser
    );

    expect(settlement.collectedClp).toBe(13990);
    expect(settlement.settledClp).toBe(13990);
    expect(settlement.pendingSettlementClp).toBe(0);

    const diegoDetail = await getPartnerDetail(diegoPartnerId, diegoUser);
    expect(diegoDetail.partner.pendingSettlementClp).toBe(0);
    expect(diegoDetail.settlements).toHaveLength(1);
    expect(diegoDetail.settlements[0].amountClp).toBe(13990);
  });

  it("Escenario E: Cambio de precio desde administración actualiza landing, conserva historial y preserva precios históricos en ventas previas", async () => {
    const updated = await updatePricingPolicy(
      {
        regularPriceClp: 17990,
        promoPriceClp: 14990,
        promoActive: true,
        reason: "Ajuste promocional segunda etapa",
      },
      adminUser
    );

    expect(updated.effectivePriceClp).toBe(14990);

    // Public landing offering immediately reflects the new price without code changes
    const publicOffering = await getPublicProductOffering();
    expect(publicOffering.effectivePriceClp).toBe(14990);
    expect(publicOffering.regularPriceClp).toBe(17990);
    expect(publicOffering.isPromoEffective).toBe(true);
    expect(publicOffering.isAvailable).toBe(true);

    // Pricing history preserves previous and new entries
    const history = await getPricingHistory();
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(history[0].previousPromoPriceClp).toBe(13990);
    expect(history[0].newPromoPriceClp).toBe(14990);

    // Previous sale from Scenario C MUST retain its historical price ($13.990)
    const sales = await listSales(adminUser);
    const oldSale = sales.find((s) => s.id === scenarioCSaleId);
    expect(oldSale).toBeDefined();
    expect(oldSale!.unitPriceClp).toBe(13990);
    expect(oldSale!.totalClp).toBe(13990);
  });

  it("Escenario F: Seguridad y RBAC impiden a un socio consultar otro socio, finanzas globales o modificar precios", async () => {
    // Diego listing partners sees ONLY himself (never Karen)
    const diegoPartners = await listPartners(diegoUser);
    expect(diegoPartners.partners.map((p) => p.id)).toEqual([diegoPartnerId]);

    // Diego trying to inspect Karen's detail -> 403
    await expect(
      getPartnerDetail(karenPartnerId, diegoUser)
    ).rejects.toMatchObject({ status: 403 });

    // Diego trying to register a sale under Karen -> 403
    await expect(
      createSale(
        {
          saleType: "B2C",
          channelCode: "VENTA_SOCIO",
          partnerId: karenPartnerId,
          status: "CONFIRMADO",
          items: [{ quantityUnits: 1 }],
        },
        diegoUser
      )
    ).rejects.toMatchObject({ status: 403 });

    // Diego trying to apply an unauthorized discount / modify price -> 403
    await expect(
      createSale(
        {
          saleType: "B2C",
          channelCode: "VENTA_SOCIO",
          authorizedDiscountClp: 1000,
          status: "CONFIRMADO",
          items: [{ quantityUnits: 1 }],
        },
        diegoUser
      )
    ).rejects.toMatchObject({ status: 403 });

    // Diego trying to change centralized pricing -> 403
    await expect(
      updatePricingPolicy(
        {
          regularPriceClp: 10000,
          promoPriceClp: 9000,
          promoActive: true,
        },
        diegoUser
      )
    ).rejects.toMatchObject({ status: 403 });

    // Diego trying to read global finances -> 403
    await expect(getFinancialOverview(diegoUser)).rejects.toMatchObject({
      status: 403,
    });

    // Diego trying to register settlement for Karen -> 403
    await expect(
      registerPartnerSettlement(
        {
          partnerId: karenPartnerId,
          amountClp: 5000,
          paymentMethod: "EFECTIVO",
        },
        diegoUser
      )
    ).rejects.toMatchObject({ status: 403 });

    // Diego trying to export profitability report -> 403
    await expect(
      buildReportDataset("profitability", diegoUser)
    ).rejects.toMatchObject({ status: 403 });
  });

  it("Escenario G: Concurrencia — dos o más ventas simultáneas de las últimas unidades disponibles jamás producen stock negativo ni dobles ventas", async () => {
    // Allocate exactly 2 bags to Karen's dedicated location (currently 0)
    const consList = await listPartners(adminUser);
    const jointId = consList.jointConsignments[0].id;
    await allocateJointConsignment(
      {
        consignmentId: jointId,
        partnerId: karenPartnerId,
        quantityUnits: 2,
        notes: "Asignación de 2 últimas bolsas para prueba de concurrencia",
      },
      adminUser
    );

    // Fire 5 simultaneous sales each requesting 2 bags directly from Karen's dedicated location
    const attempts = Array.from({ length: 5 }, (_, idx) =>
      createSale(
        {
          saleType: "B2C",
          channelCode: "VENTA_SOCIO",
          partnerId: karenPartnerId,
          sourceLocationId: karenUser.partnerLocationId,
          customerName: `Comprador Concurrente ${idx + 1}`,
          status: "CONFIRMADO",
          paymentMethod: "TRANSFERENCIA",
          items: [{ productId, lotId, quantityUnits: 2 }],
        },
        karenUser
      )
    );

    const results = await Promise.allSettled(attempts);
    const succeeded = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");

    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(4);
    for (const rej of failed) {
      expect((rej as PromiseRejectedResult).reason).toBeInstanceOf(DomainError);
      expect(((rej as PromiseRejectedResult).reason as DomainError).code).toBe(
        "INSUFFICIENT_STOCK"
      );
    }

    // Verify Karen's dedicated balance is exactly 0 (never negative) and ledger reconciles 100%
    const karenDetail = await getPartnerDetail(karenPartnerId, adminUser);
    expect(karenDetail.partner.availableUnits).toBe(0);
    const summary = await getInventorySummary();
    expect(summary.reconciliation.isReconciled).toBe(true);
  });

  it("Integridad complementaria: Pedidos pendientes vs ventas, muestras B2B sin venta, costos/IVA y reportes CSV/Excel", async () => {
    // 1. Pending order reserves stock without counting as recognized sale, and cancel returns stock
    const before = await getInventorySummary();
    const pendingOrder = await createSale(
      {
        saleType: "B2C",
        channelCode: "WHATSAPP",
        customerName: "Pedido Pendiente Test",
        status: "PENDIENTE",
        items: [{ quantityUnits: 4 }],
      },
      adminUser
    );
    expect(pendingOrder.isRecognizedSale).toBe(false);

    const duringReserve = await getInventorySummary();
    expect(duringReserve.reserved.units).toBe(before.reserved.units + 4);
    expect(duringReserve.warehouse.units).toBe(before.warehouse.units - 4);
    expect(duringReserve.sold.units).toBe(before.sold.units);

    await transitionSaleStatus(
      pendingOrder.id,
      { status: "CANCELADO", notes: "Cliente desistió" },
      adminUser
    );
    const afterCancel = await getInventorySummary();
    expect(afterCancel.reserved.units).toBe(before.reserved.units);
    expect(afterCancel.warehouse.units).toBe(before.warehouse.units);
    expect(afterCancel.reconciliation.isReconciled).toBe(true);

    // 2. B2B CRM prospect + commercial sample (not counted as sale) + conversion
    const prospect = await createCustomer(
      {
        customerType: "CAFETERIA",
        commercialName: "Cafetería Bosque Sur",
        rut: "77.555.444-2",
        contactName: "Camila Rojas",
        estimatedMonthlyKg: 12,
      },
      adminUser
    );

    const soldBeforeSample = (await getInventorySummary()).sold.units;
    await registerCommercialSample(
      {
        customerId: prospect.id,
        quantityUnits: 1,
        feedback: "Entrega para calibración en espresso",
      },
      adminUser
    );
    expect((await getInventorySummary()).sold.units).toBe(soldBeforeSample);

    // Convert prospect with a confirmed B2B sale
    await createSale(
      {
        saleType: "B2B",
        channelCode: "VENTA_B2B",
        customerId: prospect.id,
        status: "CONFIRMADO",
        paymentMethod: "TRANSFERENCIA",
        items: [{ quantityUnits: 4 }],
      },
      adminUser
    );
    const crmAfter = await listCustomers({ isB2B: true });
    expect(crmAfter.sampleMetrics.convertedProspects).toBe(1);
    expect(crmAfter.sampleMetrics.conversionRatePercent).toBe(100);

    // 3. Real lot costs & operational expenses with IVA separation
    await registerLotCost(
      {
        lotId,
        category: "COMPRA_CAFE",
        description: "Importación real primer lote",
        amountClp: 3300000,
        amountMode: "GROSS",
        isPreliminary: false,
      },
      adminUser
    );
    await registerOperationalExpense(
      {
        category: "LOGISTICA_DESPACHO",
        description: "Despachos bicimensajería",
        amountClp: 11900,
        amountMode: "GROSS",
      },
      adminUser
    );

    const fin = await getFinancialOverview(adminUser);
    expect(fin.investment.usingPreliminaryEstimates).toBe(false);
    expect(fin.investment.registeredLotCostsGrossClp).toBe(3300000);
    expect(fin.marginsAndProfit.operationalExpensesNetClp).toBe(10000);
    expect(fin.marginsAndProfit.operationalExpensesIvaClp).toBe(1900);

    // 4. Idempotency prevents double deduction
    const idemKey = "IDEM_TEST_MOV_001";
    const m1 = await recordInventoryMovement(
      {
        movementType: "REGALO",
        quantityUnits: 1,
        fromLocationCode: "BODEGA_CENTRAL",
        toLocationCode: "MUESTRAS_Y_REGALOS",
        reason: "Regalo prueba idempotencia",
        idempotencyKey: idemKey,
      },
      adminUser
    );
    const m2 = await recordInventoryMovement(
      {
        movementType: "REGALO",
        quantityUnits: 1,
        fromLocationCode: "BODEGA_CENTRAL",
        toLocationCode: "MUESTRAS_Y_REGALOS",
        reason: "Regalo prueba idempotencia",
        idempotencyKey: idemKey,
      },
      adminUser
    );
    expect(m1.deduplicated).toBe(false);
    expect(m2.deduplicated).toBe(true);
    expect(m2.movementId).toBe(m1.movementId);

    // 5. Dashboard metrics verification for ADMIN and SOCIO isolation
    const adminDash = await getDashboardMetrics(adminUser, { period: "all" });
    expect(adminDash.scope).toBe("GLOBAL");
    expect(adminDash.kpis?.reconciled).toBe(true);
    expect(adminDash.charts?.salesEvolution.length).toBeGreaterThanOrEqual(1);

    const socioDash = await getDashboardMetrics(diegoUser, { period: "all" });
    expect(socioDash.scope).toBe("PARTNER");
    expect(socioDash.partnerDetail?.partner.id).toBe(diegoPartnerId);

    // 6. CSV & Excel export verification
    const report = await buildReportDataset("profitability", adminUser);
    const csvBuf = datasetToCsv(report);
    const xlsxBuf = await datasetToExcel(report);
    expect(csvBuf.toString("utf8")).toContain("Margen Bruto");
    expect(xlsxBuf.byteLength).toBeGreaterThan(1000);
  });

  it("Escenario H: Creación de socios desde usuarios existentes, alta directa, vinculación bidireccional y protección de roles", async () => {
    // 1. Create an unlinked SOCIO user first, then create a partner from that existing user
    const existingSocioAccount = await createUserAccount(
      {
        email: "nuevo.socio@selvaalta.cl",
        name: "Socio Nuevo",
        password: "TestNewSocioPassword1!",
        role: "SOCIO",
        phone: "+56911112222",
        canRegisterSettlements: true,
      },
      adminUser
    );
    expect(existingSocioAccount.partnerId).toBeNull();

    // Non-ADMIN cannot create a partner
    await expect(
      createPartner({ userId: existingSocioAccount.id }, diegoUser)
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    const createdFromUser = await createPartner(
      {
        userId: existingSocioAccount.id,
        notes: "Alta desde usuario existente",
      },
      adminUser
    );
    expect(createdFromUser.userId).toBe(existingSocioAccount.id);
    expect(createdFromUser.name).toBe("Socio Nuevo");
    expect(createdFromUser.email).toBe("nuevo.socio@selvaalta.cl");
    expect(createdFromUser.locationCode).toBe("SOCIO_SOCIO_NUEVO");

    // Duplicate partner creation for same user must fail with 409
    await expect(
      createPartner({ userId: existingSocioAccount.id }, adminUser)
    ).rejects.toMatchObject({
      status: 409,
      code: "USER_ALREADY_LINKED_TO_PARTNER",
    });

    // Newly created partner can receive consignment, sell, and remains isolated from Diego
    await deliverConsignment(
      {
        partnerId: createdFromUser.id,
        quantityUnits: 4,
        reason: "Consignación prueba nuevo socio",
      },
      adminUser
    );
    const newSocioSession: SessionUser = {
      id: existingSocioAccount.id,
      email: existingSocioAccount.email,
      name: "Socio Nuevo",
      role: "SOCIO",
      phone: "+56911112222",
      isActive: true,
      canRegisterSettlements: true,
      partnerId: createdFromUser.id,
      partnerLocationId: createdFromUser.locationId,
    };

    const newSocioDetail = await getPartnerDetail(
      createdFromUser.id,
      newSocioSession
    );
    expect(newSocioDetail.partner.availableUnits).toBe(4);

    // New socio cannot access Diego's partner detail
    await expect(
      getPartnerDetail(diegoPartnerId, newSocioSession)
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_PARTNER_ACCESS" });

    // 2. Creating a partner from an ADMIN user MUST preserve ADMIN role (never downgrade!)
    const adminAsPartner = await createPartner(
      {
        userId: adminUser.id,
        name: "Felipe",
      },
      adminUser
    );
    expect(adminAsPartner.userId).toBe(adminUser.id);
    expect(adminAsPartner.linkedUserRole).toBe("ADMIN");
    const adminRoleRow = await query<{ role: string }>(
      "SELECT role FROM users WHERE id = $1",
      [adminUser.id]
    );
    expect(adminRoleRow.rows[0].role).toBe("ADMIN");

    // 3. Creating a standalone partner (without user) and linking an existing user afterwards
    const standalonePartner = await createPartner(
      {
        name: "Socio Independiente",
        phone: "+56933334444",
      },
      adminUser
    );
    expect(standalonePartner.userId).toBeNull();

    const unlinkedUser = await createUserAccount(
      {
        email: "independiente@selvaalta.cl",
        name: "Cuenta Independiente",
        password: "TestIndependentPass1!",
        role: "SOCIO",
        canRegisterSettlements: true,
      },
      adminUser
    );

    // Trying to steal an already-linked partner must fail with 409
    await expect(
      updateUserAccount(
        unlinkedUser.id,
        { linkPartnerId: createdFromUser.id },
        adminUser
      )
    ).rejects.toMatchObject({ status: 409, code: "PARTNER_ALREADY_LINKED" });

    // Linking to the unlinked standalone partner succeeds and backfills email
    await updateUserAccount(
      unlinkedUser.id,
      { linkPartnerId: standalonePartner.id },
      adminUser
    );
    const listAfterLink = await listPartners(adminUser);
    const linkedRow = listAfterLink.partners.find(
      (p) => p.id === standalonePartner.id
    );
    expect(linkedRow?.userId).toBe(unlinkedUser.id);
    expect(linkedRow?.linkedUserEmail).toBe("independiente@selvaalta.cl");

    // 4. Creating a SOCIO user with createPartnerProfile: true creates both atomically
    const atomicUser = await createUserAccount(
      {
        email: "atomico@selvaalta.cl",
        name: "Socio Atómico",
        password: "TestAtomicPassword1!",
        role: "SOCIO",
        canRegisterSettlements: true,
        createPartnerProfile: true,
      },
      adminUser
    );
    expect(atomicUser.partnerId).toBeTruthy();
    expect(atomicUser.partnerName).toBe("Socio Atómico");

    // Final ledger reconciliation check remains 100%
    const summaryAfter = await getInventorySummary();
    expect(summaryAfter.reconciliation.isReconciled).toBe(true);
  });

  it("Escenario I: Pricing centralizado por tier (Pack 1 kg $49.990 y Caja 3 kg $129.990), validación de múltiplos y actualización histórica", async () => {
    // 1. Default seeded closed tier prices survive prior promo edits (backwards-compatible)
    const active = await getActivePricing();
    expect(active.pack1kgPriceClp).toBe(49990);
    expect(active.pack3kgPriceClp).toBe(129990);
    expect(active.pack1kgEffectivePriceClp).toBe(49990);
    expect(active.pack3kgEffectivePriceClp).toBe(129990);

    const catalogBefore = await getPublicProductOffering();
    expect(catalogBefore.pack1kgPriceClp).toBe(49990);
    expect(catalogBefore.pack3kgPriceClp).toBe(129990);
    expect(catalogBefore.pack1kgDiscountPercent).toBe(31);
    expect(catalogBefore.pack3kgDiscountPercent).toBe(40);

    // 2. Non-multiple quantities for volume tiers must be rejected cleanly
    await expect(
      createSale(
        {
          saleType: "B2C",
          channelCode: "VENTA_DIRECTA",
          customerName: "Cliente Múltiplo Inválido",
          status: "CONFIRMADO",
          items: [{ quantityUnits: 5, tierCode: "PACK_1KG" }],
        },
        adminUser
      )
    ).rejects.toMatchObject({ status: 400, code: "INVALID_TIER_QUANTITY" });

    // 3. Confirmed sales using PACK_1KG (4x250g) and PACK_3KG (12x250g) charge exact closed prices
    const sale1kg = await createSale(
      {
        saleType: "B2C",
        channelCode: "VENTA_DIRECTA",
        customerName: "Cliente Pack 1 Kilo",
        status: "CONFIRMADO",
        paymentMethod: "TRANSFERENCIA",
        items: [{ quantityUnits: 4, grind: "Grano Entero", tierCode: "PACK_1KG" }],
      },
      adminUser
    );
    expect(sale1kg.totalClp).toBe(49990);
    expect(sale1kg.items[0].quantityUnits).toBe(4);
    expect(sale1kg.items[0].weightKg).toBe(1);
    expect(sale1kg.items[0].lineTotalClp).toBe(49990);

    const sale3kg = await createSale(
      {
        saleType: "B2C",
        channelCode: "VENTA_DIRECTA",
        customerName: "Cliente Caja 3 Kilos",
        status: "CONFIRMADO",
        paymentMethod: "TRANSFERENCIA",
        items: [{ quantityUnits: 12, grind: "Grano Entero", tierCode: "PACK_3KG" }],
      },
      adminUser
    );
    expect(sale3kg.totalClp).toBe(129990);
    expect(sale3kg.items[0].quantityUnits).toBe(12);
    expect(sale3kg.items[0].weightKg).toBe(3);
    expect(sale3kg.items[0].lineTotalClp).toBe(129990);

    // 4. Updating tier prices from Admin reflects immediately on public catalog & history,
    // while prior sales keep their exact historical totals
    await updatePricingPolicy(
      {
        regularPriceClp: 17990,
        promoPriceClp: 13990,
        pack1kgPriceClp: 51990,
        pack3kgPriceClp: 134990,
        promoActive: true,
        reason: "Prueba de actualización de tiers por volumen",
      },
      adminUser
    );

    const catalogAfter = await getPublicProductOffering();
    expect(catalogAfter.pack1kgPriceClp).toBe(51990);
    expect(catalogAfter.pack3kgPriceClp).toBe(134990);

    const history = await getPricingHistory();
    expect(history[0].newPack1kgPriceClp).toBe(51990);
    expect(history[0].newPack3kgPriceClp).toBe(134990);
    expect(history[0].previousPack1kgPriceClp).toBe(49990);
    expect(history[0].previousPack3kgPriceClp).toBe(129990);

    const allSales = await listSales(adminUser);
    expect(allSales.find((s) => s.id === sale1kg.id)?.totalClp).toBe(49990);
    expect(allSales.find((s) => s.id === sale3kg.id)?.totalClp).toBe(129990);

    // Restore canonical closed tier prices ($49.990 and $129.990)
    await updatePricingPolicy(
      {
        regularPriceClp: 17990,
        promoPriceClp: 13990,
        pack1kgPriceClp: 49990,
        pack3kgPriceClp: 129990,
        promoActive: true,
        reason: "Restaurar tarifas cerradas 1kg y 3kg",
      },
      adminUser
    );

    const summaryFinal = await getInventorySummary();
    expect(summaryFinal.reconciliation.isReconciled).toBe(true);
  });

  it("Escenario J: Pedidos web (/club) — reserva stock, expone código SAR y despacho en /admin/ventas, y rechaza pedidos sin stock sin dejar órdenes huérfanas", async () => {
    const invBefore = await getInventorySummary();

    // 1. Web order for Pack 1 Kilo ($49.990, free shipping) with tampered grind -> forced to Grano Entero
    const packOrder = await createWizardOfOzOrder({
      name: "Camila Morales",
      email: "camila.morales@ejemplo.cl",
      phone: "+56 9 7777 8888",
      address: "Av. Irarrázaval 2500 Depto 804",
      city: "Ñuñoa",
      region: "Región Metropolitana de Santiago",
      notes: "Dejar en conserjería",
      items: [
        {
          id: "marsellesa-1kg",
          quantity: 1,
          grind: "Moka Italiana (Fina)",
        },
      ],
    });

    expect(packOrder.success).toBe(true);
    expect(packOrder.orderNumber).toMatch(/^SAR-\d{6}$/);
    expect(packOrder.total).toBe(49990);

    const invAfterPack = await getInventorySummary();
    expect(invAfterPack.warehouse.units).toBe(invBefore.warehouse.units - 4);
    expect(invAfterPack.reserved.units).toBe(invBefore.reserved.units + 4);
    expect(invAfterPack.sold.units).toBe(invBefore.sold.units);

    // Verify listSales exposes SAR code, dispatch notes, and shipping for /admin/ventas
    const salesList = await listSales(adminUser);
    const webSale = salesList.find(
      (s) => s.legacyOrderNumber === packOrder.orderNumber
    );
    expect(webSale).toBeDefined();
    expect(webSale?.channelCode).toBe("TIENDA_WEB");
    expect(webSale?.status).toBe("PENDIENTE");
    expect(webSale?.totalClp).toBe(49990);
    expect(webSale?.shippingClp).toBe(0);
    expect(webSale?.notes).toContain("Av. Irarrázaval 2500 Depto 804, Ñuñoa");
    expect(webSale?.notes).toContain("Tel: +56 9 7777 8888");
    expect(webSale?.notes).toContain("Email: camila.morales@ejemplo.cl");
    expect(webSale?.notes).toContain("Dejar en conserjería");

    // Verify server-side forced grind = Grano Entero in sale_items
    const itemRes = await query<{ grind: string }>(
      "SELECT grind FROM sale_items WHERE sale_id = $1",
      [webSale!.id]
    );
    expect(itemRes.rows[0]?.grind).toBe("Grano Entero");

    // 2. Single 250g bag web order charges $13.990 + $3.900 shipping = $17.890
    const singleOrder = await createWizardOfOzOrder({
      name: "Matías Soto",
      email: "matias.soto@ejemplo.cl",
      phone: "+56 9 6666 5555",
      address: "Calle Los Leones 420",
      city: "Providencia",
      region: "Región Metropolitana de Santiago",
      items: [{ id: "marsellesa-250g", quantity: 1 }],
    });
    expect(singleOrder.success).toBe(true);
    expect(singleOrder.total).toBe(17890);

    const singleSale = (await listSales(adminUser)).find(
      (s) => s.legacyOrderNumber === singleOrder.orderNumber
    );
    expect(singleSale?.shippingClp).toBe(3900);
    expect(singleSale?.totalClp).toBe(17890);

    // 3. Out-of-stock web order MUST fail cleanly with INSUFFICIENT_STOCK and leave ZERO orphan rows
    const ordersCountBefore = Number(
      (await query<{ count: string }>("SELECT COUNT(*) AS count FROM orders")).rows[0]
        .count
    );
    const salesCountBefore = Number(
      (await query<{ count: string }>("SELECT COUNT(*) AS count FROM sales")).rows[0]
        .count
    );
    const invBeforeOversell = await getInventorySummary();

    // Two lines of 50 × 12 bags = 1200 bags > available warehouse stock (~757 bags)
    const oversellOrder = await createWizardOfOzOrder({
      name: "Pedido Sobre Stock",
      email: "oversell@ejemplo.cl",
      phone: "+56 9 5555 4444",
      address: "Av. Apoquindo 4500",
      city: "Las Condes",
      region: "Región Metropolitana de Santiago",
      items: [
        { id: "marsellesa-3kg", quantity: 50 },
        { id: "marsellesa-3kg", quantity: 50 },
      ],
    });

    expect(oversellOrder.success).toBe(false);
    expect(oversellOrder.code).toBe("INSUFFICIENT_STOCK");
    expect(oversellOrder.error).toContain("stock suficiente");

    const ordersCountAfter = Number(
      (await query<{ count: string }>("SELECT COUNT(*) AS count FROM orders")).rows[0]
        .count
    );
    const salesCountAfter = Number(
      (await query<{ count: string }>("SELECT COUNT(*) AS count FROM sales")).rows[0]
        .count
    );
    expect(ordersCountAfter).toBe(ordersCountBefore);
    expect(salesCountAfter).toBe(salesCountBefore);

    const invAfterOversell = await getInventorySummary();
    expect(invAfterOversell.warehouse.units).toBe(invBeforeOversell.warehouse.units);
    expect(invAfterOversell.reserved.units).toBe(invBeforeOversell.reserved.units);
    expect(invAfterOversell.reconciliation.isReconciled).toBe(true);
  });
});
