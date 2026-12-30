import { withTransaction, query, closePool } from "../src/lib/db";
import { runMigrations } from "../src/lib/migrations";
import { hashPassword } from "../src/lib/auth";
import { unitsToKg } from "../src/lib/money";

export interface SeedOptions {
  includeInitialConsignment?: boolean;
  adminEmail?: string;
  adminName?: string;
  adminPassword?: string;
  /**
   * Optional flag used ONLY in automated integration tests to also create
   * SOCIO / OPERADOR user logins. In production and standard bootstrap,
   * ONLY the single master ADMIN account is created; all other users are
   * created from the admin panel by the master administrator.
   */
  createTestUsers?: boolean;
  diegoPassword?: string;
  karenPassword?: string;
  operatorPassword?: string;
}

/**
 * Idempotent operational seed for Selva Alta Roasters.
 * Registers ONLY the confirmed initial operational reality (no fabricated roast dates or fake sales):
 * - Single Master Admin account: felipe@selvaalta.cl (password MUST come from ADMIN_INITIAL_PASSWORD env var)
 * - Product: Marsellesa de Altura 250g (Tingo María, Huánuco, Perú, 1.820 msnm, 87.0 SCA)
 * - Centralized Pricing Policy: Regular $17.990 CLP / Promo $13.990 CLP (active)
 * - First Lot (LOTE-INICIAL-001): 200 kg = 800 bags of 250g, preliminary cost range $3.200.000 - $3.400.000 CLP
 * - Partners: Diego & Karen (partner fichas ready to link when master admin creates their user accounts)
 * - First Consignment Operation: 3 kg total (12 bags of 250g) delivered jointly to Diego & Karen (unallocated split)
 * - Configurable Sales Channels
 */
export async function seedInitialOperations(options?: SeedOptions) {
  await runMigrations();

  const adminEmail = (
    options?.adminEmail ||
    process.env.ADMIN_EMAIL ||
    "felipe@selvaalta.cl"
  )
    .trim()
    .toLowerCase();
  const adminName = (
    options?.adminName ||
    process.env.ADMIN_NAME ||
    "Felipe · Administración Maestra"
  ).trim();
  const adminPassword =
    options?.adminPassword || process.env.ADMIN_INITIAL_PASSWORD || "";

  const includeInitialConsignment = options?.includeInitialConsignment ?? true;

  return withTransaction(async (client) => {
    // 1. Single Master Admin user
    let adminId: string;
    const existingAdmin = await query<{ id: string }>(
      "SELECT id FROM users WHERE LOWER(email) = $1",
      [adminEmail],
      client
    );
    if (existingAdmin.rows[0]) {
      adminId = existingAdmin.rows[0].id;
    } else {
      if (!adminPassword || adminPassword.length < 8) {
        throw new Error(
          `Debe configurar ADMIN_INITIAL_PASSWORD (mínimo 8 caracteres) en las variables de entorno para crear la cuenta maestra ${adminEmail}.`
        );
      }
      const created = await query<{ id: string }>(
        `INSERT INTO users (email, name, password_hash, role, can_register_settlements)
         VALUES ($1, $2, $3, 'ADMIN', TRUE)
         RETURNING id`,
        [adminEmail, adminName, hashPassword(adminPassword)],
        client
      );
      adminId = created.rows[0].id;
    }

    // Optional test-only operator account
    if (options?.createTestUsers && options.operatorPassword) {
      await query(
        `INSERT INTO users (email, name, password_hash, role, can_register_settlements)
         VALUES ($1, $2, $3, 'OPERADOR', FALSE)
         ON CONFLICT (email) DO NOTHING`,
        [
          "operaciones@selvaalta.cl",
          "Operaciones Selva Alta",
          hashPassword(options.operatorPassword),
        ],
        client
      );
    }

    // 2. Core locations
    const ensureLocation = async (
      code: string,
      name: string,
      locationType: string,
      isSharedPool: boolean = false
    ): Promise<string> => {
      const existing = await query<{ id: string }>(
        "SELECT id FROM inventory_locations WHERE code = $1",
        [code],
        client
      );
      if (existing.rows[0]) return existing.rows[0].id;
      const inserted = await query<{ id: string }>(
        `INSERT INTO inventory_locations (code, name, location_type, is_shared_pool)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [code, name, locationType, isSharedPool],
        client
      );
      return inserted.rows[0].id;
    };

    const warehouseLocId = await ensureLocation(
      "BODEGA_CENTRAL",
      "Bodega Central Selva Alta",
      "WAREHOUSE"
    );
    await ensureLocation(
      "RESERVADO",
      "Inventario Reservado (Pedidos Pendientes)",
      "RESERVED"
    );
    await ensureLocation("VENDIDO", "Inventario Vendido", "SOLD");
    await ensureLocation(
      "MUESTRAS_Y_REGALOS",
      "Muestras Comerciales, Regalos y Mermas",
      "CONSUMED"
    );
    const jointPoolLocId = await ensureLocation(
      "CONSIGNACION_CONJUNTA_DIEGO_KAREN",
      "Consignación Conjunta Diego y Karen (Por asignar)",
      "PARTNER_CONSIGNMENT",
      true
    );

    // 3. Partners: Diego and Karen (fichas created without user logins unless createTestUsers=true)
    const ensurePartner = async (
      name: string,
      locCode: string,
      testEmail?: string,
      testPassword?: string
    ): Promise<{ partnerId: string; locationId: string; userId: string | null }> => {
      let userId: string | null = null;
      if (options?.createTestUsers && testEmail && testPassword) {
        const uRes = await query<{ id: string }>(
          "SELECT id FROM users WHERE LOWER(email) = $1",
          [testEmail],
          client
        );
        if (uRes.rows[0]) {
          userId = uRes.rows[0].id;
        } else {
          const insertedUser = await query<{ id: string }>(
            `INSERT INTO users (email, name, password_hash, role, can_register_settlements)
             VALUES ($1, $2, $3, 'SOCIO', TRUE)
             RETURNING id`,
            [testEmail, name, hashPassword(testPassword)],
            client
          );
          userId = insertedUser.rows[0].id;
        }
      }

      const locId = await ensureLocation(
        locCode,
        `Consignación Socio: ${name}`,
        "PARTNER_CONSIGNMENT",
        false
      );

      const existingPartner = await query<{ id: string }>(
        "SELECT id FROM partners WHERE LOWER(name) = LOWER($1)",
        [name],
        client
      );

      let partnerId: string;
      if (existingPartner.rows[0]) {
        partnerId = existingPartner.rows[0].id;
        if (userId) {
          await query(
            "UPDATE partners SET user_id = COALESCE(user_id, $1), location_id = COALESCE(location_id, $2) WHERE id = $3",
            [userId, locId, partnerId],
            client
          );
        }
      } else {
        const insertedPartner = await query<{ id: string }>(
          `INSERT INTO partners (user_id, name, email, location_id, notes)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [
            userId,
            name,
            options?.createTestUsers ? (testEmail ?? null) : null,
            locId,
            "Socio comercializador de Selva Alta Roasters.",
          ],
          client
        );
        partnerId = insertedPartner.rows[0].id;
      }

      await query(
        "UPDATE inventory_locations SET partner_id = $1 WHERE id = $2",
        [partnerId, locId],
        client
      );

      return { partnerId, locationId: locId, userId };
    };

    const diego = await ensurePartner(
      "Diego",
      "SOCIO_DIEGO",
      "diego@selvaalta.cl",
      options?.diegoPassword
    );
    const karen = await ensurePartner(
      "Karen",
      "SOCIO_KAREN",
      "karen@selvaalta.cl",
      options?.karenPassword
    );

    // 4. Configurable Sales Channels
    const channels = [
      {
        code: "VENTA_DIRECTA",
        name: "Venta directa",
        desc: "Venta presencial o directa administrada por Selva Alta",
      },
      {
        code: "WHATSAPP",
        name: "WhatsApp",
        desc: "Pedidos y ventas cerradas vía WhatsApp +569 97997447",
      },
      {
        code: "VENTA_SOCIO",
        name: "Venta por socio",
        desc: "Comercialización desde inventario en consignación de socios",
      },
      {
        code: "VENTA_B2B",
        name: "Venta B2B",
        desc: "Ventas mayoristas a cafeterías, restaurantes, hoteles y empresas",
      },
      {
        code: "TIENDA_WEB",
        name: "Tienda Web (El Club)",
        desc: "Pedidos recibidos desde selvaalta.cl/club",
      },
    ];
    for (const ch of channels) {
      await query(
        `INSERT INTO sales_channels (code, name, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [ch.code, ch.name, ch.desc],
        client
      );
    }

    // 5. Primary Product: Marsellesa 250g (Tingo María, Huánuco, Perú, 1.820 msnm, 87 SCA)
    let productId: string;
    const existingProd = await query<{ id: string }>(
      "SELECT id FROM products WHERE sku = 'SAR-MARS-250G'",
      [],
      client
    );
    if (existingProd.rows[0]) {
      productId = existingProd.rows[0].id;
    } else {
      const insertedProd = await query<{ id: string }>(
        `INSERT INTO products (
           sku, name, origin_country, origin_region, variety,
           altitude_masl, sca_score, presentation, unit_weight_grams, image_url
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          "SAR-MARS-250G",
          "Café de Especialidad Marsellesa de Altura (250g)",
          "Perú",
          "Tingo María, Huánuco",
          "Marsellesa",
          1820,
          87.0,
          "Café tostado en grano · Bolsa sellada 250g",
          250,
          "/images/origen/bolsa-y-extraccion.png",
        ],
        client
      );
      productId = insertedProd.rows[0].id;
    }

    // 6. Centralized Pricing Policy ($17.990 regular, $13.990 promo active, Pack 1kg $49.990, Caja 3kg $129.990)
    const existingPolicy = await query<{ id: string }>(
      "SELECT id FROM pricing_policies WHERE product_id = $1",
      [productId],
      client
    );
    if (!existingPolicy.rows[0]) {
      await query(
        `INSERT INTO pricing_policies (
           product_id, regular_price_clp, promo_price_clp, promo_active,
           pack_1kg_price_clp, pack_3kg_price_clp,
           currency, includes_iva, updated_by
         )
         VALUES ($1, 17990.00, 13990.00, TRUE, 49990.00, 129990.00, 'CLP', TRUE, $2)`,
        [productId, adminId],
        client
      );
      await query(
        `INSERT INTO pricing_history (
           product_id, previous_regular_price_clp, new_regular_price_clp,
           previous_promo_price_clp, new_promo_price_clp,
           previous_promo_active, new_promo_active,
           previous_pack_1kg_price_clp, new_pack_1kg_price_clp,
           previous_pack_3kg_price_clp, new_pack_3kg_price_clp,
           reason, changed_by
         )
         VALUES ($1, NULL, 17990.00, NULL, 13990.00, NULL, TRUE, NULL, 49990.00, NULL, 129990.00, $2, $3)`,
        [
          productId,
          "Política comercial inicial de precio único y packs por volumen Selva Alta Roasters",
          adminId,
        ],
        client
      );
    }

    // 7. Initial Lot: 200 kg = 800 bags of 250g (NO fabricated roast_date)
    let lotId: string;
    const existingLot = await query<{ id: string }>(
      "SELECT id FROM inventory_lots WHERE lot_code = 'LOTE-INICIAL-001'",
      [],
      client
    );
    if (existingLot.rows[0]) {
      lotId = existingLot.rows[0].id;
    } else {
      const insertedLot = await query<{ id: string }>(
        `INSERT INTO inventory_lots (
           lot_code, product_id, initial_units, initial_weight_kg,
           estimated_total_cost_min_clp, estimated_total_cost_max_clp,
           estimated_unit_cost_min_clp, estimated_unit_cost_max_clp,
           cost_is_preliminary, roast_date, received_at, notes, created_by
         )
         VALUES (
           'LOTE-INICIAL-001', $1, 800, 200.000,
           3200000.00, 3400000.00,
           4000.00, 4250.00,
           TRUE, NULL, NOW(),
           'Primer lote de referencia: 200 kg (800 bolsas de 250g). Costos estimados preliminares puesto en Chile ($3.200.000 a $3.400.000 CLP; $4.000 a $4.250 por bolsa). Sin fecha de tueste confirmada en origen.',
           $2
         )
         RETURNING id`,
        [productId, adminId],
        client
      );
      lotId = insertedLot.rows[0].id;

      await query(
        `INSERT INTO inventory_movements (
           movement_code, product_id, lot_id, movement_type,
           quantity_units, unit_label, weight_kg,
           from_location_id, to_location_id, responsible_user_id,
           reason, observations, reference_type, reference_id, idempotency_key
         )
         VALUES (
           'MOV-INIT-0001', $1, $2, 'RECEPCION',
           800, 'bolsa_250g', 200.000,
           NULL, $3, $4,
           'Recepción de inventario inicial primer lote',
           '200 kg recibidos equivalentes a 800 bolsas selladas de 250g.',
           'LOT_RECEIPT', $2, 'SEED_INITIAL_LOT_RECEIPT_001'
         )`,
        [productId, lotId, warehouseLocId, adminId],
        client
      );

      await query(
        `INSERT INTO inventory_balances (product_id, lot_id, location_id, units, weight_kg)
         VALUES ($1, $2, $3, 800, 200.000)
         ON CONFLICT (product_id, lot_id, location_id) DO NOTHING`,
        [productId, lotId, warehouseLocId],
        client
      );
    }

    // 8. First Consignment Operation: 3 kg total (12 bags of 250g) to Diego & Karen (unallocated joint delivery)
    if (includeInitialConsignment) {
      const existingConsignment = await query<{ id: string }>(
        "SELECT id FROM consignments WHERE consignment_code = 'CONS-INIT-0001'",
        [],
        client
      );
      if (!existingConsignment.rows[0]) {
        const qtyUnits = 12;
        const weightKg = unitsToKg(qtyUnits, 250);

        const whBal = await query<{ id: string; units: number }>(
          `SELECT id, units FROM inventory_balances
           WHERE product_id = $1 AND lot_id = $2 AND location_id = $3
           FOR UPDATE`,
          [productId, lotId, warehouseLocId],
          client
        );
        if (!whBal.rows[0] || whBal.rows[0].units < qtyUnits) {
          throw new Error(
            "Stock insuficiente en bodega para registrar consignación inicial."
          );
        }

        const newWhUnits = whBal.rows[0].units - qtyUnits;
        await query(
          `UPDATE inventory_balances
           SET units = $1, weight_kg = $2, updated_at = NOW()
           WHERE id = $3`,
          [newWhUnits, unitsToKg(newWhUnits, 250), whBal.rows[0].id],
          client
        );

        await query(
          `INSERT INTO inventory_balances (product_id, lot_id, location_id, units, weight_kg)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (product_id, lot_id, location_id)
           DO UPDATE SET
             units = inventory_balances.units + EXCLUDED.units,
             weight_kg = inventory_balances.weight_kg + EXCLUDED.weight_kg,
             updated_at = NOW()`,
          [productId, lotId, jointPoolLocId, qtyUnits, weightKg],
          client
        );

        const movRes = await query<{ id: string }>(
          `INSERT INTO inventory_movements (
             movement_code, product_id, lot_id, movement_type,
             quantity_units, unit_label, weight_kg,
             from_location_id, to_location_id, responsible_user_id,
             reason, observations, reference_type, idempotency_key
           )
           VALUES (
             'MOV-CONS-0001', $1, $2, 'ENTREGA_SOCIO',
             $3, 'bolsa_250g', $4,
             $5, $6, $7,
             'Comercialización',
             'Primera entrega comercial a Diego y Karen: 3 kg en total (12 bolsas de 250g), pendiente de asignación individual y rendición.',
             'CONSIGNMENT', 'SEED_INITIAL_CONSIGNMENT_001'
           )
           RETURNING id`,
          [
            productId,
            lotId,
            qtyUnits,
            weightKg,
            warehouseLocId,
            jointPoolLocId,
            adminId,
          ],
          client
        );

        await query(
          `INSERT INTO consignments (
             consignment_code, product_id, lot_id, partner_id,
             destination_location_id, is_joint_delivery, joint_partner_ids,
             quantity_units, weight_kg, allocated_units, status,
             reason, observations, created_by, movement_id
           )
           VALUES (
             'CONS-INIT-0001', $1, $2, NULL,
             $3, TRUE, $4::uuid[],
             $5, $6, 0, 'PENDIENTE_RENDICION',
             'Comercialización',
             'Entrega total de 3 kg (12 bolsas de 250g) a Diego y Karen. Distribución individual pendiente de registro.',
             $7, $8
           )`,
          [
            productId,
            lotId,
            jointPoolLocId,
            [diego.partnerId, karen.partnerId],
            qtyUnits,
            weightKg,
            adminId,
            movRes.rows[0].id,
          ],
          client
        );
      }
    }

    return {
      adminId,
      adminEmail,
      productId,
      lotId,
      warehouseLocId,
      jointPoolLocId,
      diego,
      karen,
    };
  });
}

const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("seed.ts");

if (isDirectExecution) {
  seedInitialOperations()
    .then((res) => {
      console.log("[seed] Operación inicial de Selva Alta verificada/creada:", {
        masterAdmin: res.adminEmail,
        productId: res.productId,
        lotId: res.lotId,
      });
    })
    .catch((err) => {
      console.error("[seed] Error:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closePool();
    });
}
