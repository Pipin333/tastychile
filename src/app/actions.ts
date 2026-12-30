"use server";

import { sql } from "@/lib/db";
import {
  sendOrderNotification,
  sendOrderConfirmation,
  sendB2BNotification,
  sendB2BConfirmation,
  sendWaitlistWelcome,
} from "@/lib/email";
import { EmailOrderData, OrderItem } from "@/lib/email-templates";
import {
  normalizeComunaRM,
  normalizeStreetAddress,
  isKnownRuralRM,
} from "@/lib/comunas-rm";

import { getPublicProductOffering } from "@/lib/services/public-catalog";
import { createSale } from "@/lib/services/sales";
import { createCustomer } from "@/lib/services/crm";
import { isDatabaseConfigured } from "@/lib/db";
import { DomainError } from "@/lib/domain-errors";

const ALLOWED_REGION = "Región Metropolitana de Santiago";
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

/**
 * Sanitizes open text fields before storing in PostgreSQL or rendering in emails.
 * Strips control characters and angle brackets, collapses whitespace, and enforces max length.
 */
function sanitizeText(
  value: string | undefined | null,
  maxLength: number
): string {
  if (!value) return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

// Storefront tier mapping synced with centralized pricing_policies (unit 250g, Pack 1kg, Caja 3kg)
const TIER_BAGS: Record<
  string,
  { name: string; bags: number; tierCode: "UNIT_250G" | "PACK_1KG" | "PACK_3KG" }
> = {
  "marsellesa-250g": {
    name: "Marsellesa de Altura · 250g (1 bolsa)",
    bags: 1,
    tierCode: "UNIT_250G",
  },
  "marsellesa-1kg": {
    name: "Marsellesa de Altura · Pack 1 kg (4 × 250g)",
    bags: 4,
    tierCode: "PACK_1KG",
  },
  "marsellesa-3kg": {
    name: "Marsellesa de Altura · Caja 3 kg (12 × 250g)",
    bags: 12,
    tierCode: "PACK_3KG",
  },
};

/**
 * Creates an order in "Mago de Oz" mode synced with centralized tier pricing and ERP pending orders.
 * Sanitizes inputs, enforces whole bean while ground formats are coming soon, reserves stock in ERP (PENDIENTE status),
 * preserves legacy orders table, and sends instant email via Resend.
 */
export async function createWizardOfOzOrder(payload: {
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  region: string;
  notes?: string;
  items: Array<{
    id: string;
    quantity: number;
    grind?: string;
  }>;
}) {
  const cleanName = sanitizeText(payload.name, 100);
  const cleanEmail = sanitizeText(payload.email, 120).toLowerCase();
  const cleanPhone = sanitizeText(payload.phone, 35);
  const cleanAddress = normalizeStreetAddress(payload.address);
  const canonicalComuna = normalizeComunaRM(payload.city);
  const cleanRegion = sanitizeText(payload.region, 80);
  const cleanNotes = sanitizeText(payload.notes, 400);
  const { items } = payload;

  if (
    !cleanName ||
    !cleanEmail ||
    !cleanPhone ||
    !cleanAddress ||
    !payload.city ||
    !cleanRegion
  ) {
    return {
      success: false,
      error: "Por favor completa todos los datos de contacto y entrega.",
    };
  }

  if (!EMAIL_REGEX.test(cleanEmail)) {
    return {
      success: false,
      error: "Por favor ingresa un correo electrónico válido.",
    };
  }

  if (!canonicalComuna) {
    if (isKnownRuralRM(payload.city)) {
      return {
        success: false,
        error:
          "Por el momento nuestro despacho en bicimensajería solo cubre las 35 comunas del Gran Santiago urbano. Para envíos a comunas rurales o regiones, escríbenos a comercial@selvaalta.cl.",
      };
    }
    return {
      success: false,
      error:
        "Por el momento solo realizamos despachos a las 35 comunas del Gran Santiago urbano.",
    };
  }

  if (cleanRegion !== ALLOWED_REGION) {
    return {
      success: false,
      error:
        "Por el momento solo realizamos despachos a comunas de la Región Metropolitana de Santiago.",
    };
  }

  if (!items || items.length === 0) {
    return { success: false, error: "Tu selección de café está vacía." };
  }

  try {
    const offering = await getPublicProductOffering();
    const regularUnitPrice = offering.regularPriceClp;

    let subtotal = 0;
    const erpSaleItems: Array<{
      quantityUnits: number;
      grind: string;
      tierCode: "UNIT_250G" | "PACK_1KG" | "PACK_3KG";
    }> = [];

    const validatedItems: OrderItem[] = items.map((item) => {
      const tier = TIER_BAGS[item.id] || TIER_BAGS["marsellesa-250g"];
      const qty = Math.min(50, Math.max(1, Math.floor(Number(item.quantity) || 1)));
      const tierPrice =
        tier.tierCode === "PACK_1KG"
          ? offering.pack1kgPriceClp
          : tier.tierCode === "PACK_3KG"
            ? offering.pack3kgPriceClp
            : offering.effectivePriceClp;
      const tierRegularPrice = regularUnitPrice * tier.bags;
      const perBagApprox = Math.round(tierPrice / tier.bags);
      subtotal += tierPrice * qty;

      // Ground formats are currently disabled ("Próximamente"); enforce Grano Entero server-side
      const cleanGrind = "Grano Entero";
      erpSaleItems.push({
        quantityUnits: tier.bags * qty,
        grind: cleanGrind,
        tierCode: tier.tierCode,
      });

      return {
        id: sanitizeText(item.id, 40),
        name: tier.name,
        price: tierPrice,
        quantity: qty,
        grind: cleanGrind,
        detail: `${tier.bags} ${tier.bags === 1 ? "bolsa" : "bolsas"} de 250g ($${perBagApprox.toLocaleString("es-CL")} c/u${tierPrice < tierRegularPrice ? ` · Normal $${tierRegularPrice.toLocaleString("es-CL")}` : ""})`,
      };
    });

    // Despacho sin costo desde Pack 1 kg (4 bolsas de 250g) en Gran Santiago urbano
    const totalBags = erpSaleItems.reduce((sum, it) => sum + it.quantityUnits, 0);
    const shipping =
      totalBags >= 4 || subtotal >= offering.pack1kgPriceClp ? 0 : 3900;
    const total = subtotal + shipping;

    const orderNumber = `SAR-${Math.floor(100000 + Math.random() * 900000)}`;

    const orderData: EmailOrderData = {
      order_number: orderNumber,
      customer_name: cleanName,
      customer_email: cleanEmail,
      customer_phone: cleanPhone,
      customer_address: cleanAddress,
      customer_city: canonicalComuna,
      customer_region: ALLOWED_REGION,
      items: validatedItems,
      subtotal,
      shipping,
      total,
      notes: cleanNotes,
    };

    if (isDatabaseConfigured()) {
      // 1. Authoritative ERP registration & atomic stock reservation (FOR UPDATE on warehouse balance)
      try {
        await createSale(
          {
            saleType: "B2C",
            channelCode: "TIENDA_WEB",
            customerName: cleanName,
            status: "PENDIENTE",
            paymentMethod: "POR_DEFINIR",
            shippingClp: shipping,
            notes: `${cleanAddress}, ${canonicalComuna}. Tel: ${cleanPhone}. Email: ${cleanEmail}${cleanNotes ? ` | ${cleanNotes}` : ""}`,
            idempotencyKey: `WEB_ORDER_${orderNumber}`,
            legacyOrderNumber: orderNumber,
            items: erpSaleItems,
          },
          null
        );
      } catch (erpError) {
        if (erpError instanceof DomainError) {
          if (erpError.code === "INSUFFICIENT_STOCK") {
            const details = erpError.details as
              | { availableUnits?: number }
              | undefined;
            const available = details?.availableUnits ?? 0;
            return {
              success: false,
              code: "INSUFFICIENT_STOCK",
              error:
                available <= 0
                  ? "Lo sentimos, por el momento este lote se encuentra temporalmente agotado. Escríbenos por WhatsApp al +56 9 9799 7447 para avisarte apenas ingrese el próximo tueste."
                  : "Lo sentimos, en este momento no contamos con stock suficiente para la cantidad solicitada. Prueba con un formato menor o escríbenos por WhatsApp al +56 9 9799 7447 para coordinar tu pedido.",
            };
          }
          return {
            success: false,
            code: erpError.code,
            error: erpError.message,
          };
        }

        console.error(
          "[createWizardOfOzOrder] Error registrando pedido web en ERP:",
          erpError
        );
        return {
          success: false,
          error:
            "Hubo un inconveniente al registrar tu pedido en el sistema. Por favor intenta nuevamente o escríbenos por WhatsApp al +56 9 9799 7447.",
        };
      }

      // 2. Mirror record in legacy `orders` table (non-blocking once ERP sale is committed)
      try {
        const serializedItems = JSON.stringify(validatedItems);
        await sql`
          INSERT INTO orders (
            order_number,
            customer_name,
            customer_email,
            customer_phone,
            customer_address,
            customer_city,
            customer_region,
            items,
            subtotal,
            shipping,
            total,
            status,
            notes,
            source
          )
          VALUES (
            ${orderNumber},
            ${orderData.customer_name},
            ${orderData.customer_email},
            ${orderData.customer_phone},
            ${orderData.customer_address},
            ${orderData.customer_city},
            ${orderData.customer_region},
            ${serializedItems},
            ${subtotal},
            ${shipping},
            ${total},
            'mago_de_oz_pending',
            ${orderData.notes || ""},
            'marsellesa_order'
          );
        `;
      } catch (legacyErr) {
        console.warn(
          "[DB legacy orders] Pedido guardado en ERP, pero falló copia en tabla legacy orders:",
          legacyErr
        );
      }
    }

    const internalEmailRes = await sendOrderNotification(orderData);
    // Pausa breve de 600ms para respetar el rate limit de Resend (2 req/seg en plan gratuito)
    await new Promise((resolve) => setTimeout(resolve, 600));
    const customerEmailRes = await sendOrderConfirmation(orderData);

    return {
      success: true,
      orderNumber,
      customerName: orderData.customer_name,
      total,
      emailStatus: {
        internalSent: internalEmailRes.success,
        customerSent: customerEmailRes.success,
        mock: Boolean(internalEmailRes.mock || customerEmailRes.mock),
        diagnostic:
          customerEmailRes.errorMessage || internalEmailRes.errorMessage || null,
      },
      message:
        "Pedido recibido. Un representante de Selva Alta se contactará en breve para coordinar la entrega y el pago.",
    };
  } catch (error: unknown) {
    console.error("[createWizardOfOzOrder] Error procesando pedido:", error);
    return {
      success: false,
      error:
        "Hubo un inconveniente al registrar tu pedido. Por favor escríbenos directamente a comercial@selvaalta.cl.",
    };
  }
}

/**
 * Handles B2B commercial contact submission.
 */
export async function addB2BContact(formData: FormData) {
  const name = sanitizeText(formData.get("name")?.toString(), 100);
  const company = sanitizeText(formData.get("company")?.toString(), 120);
  const email = sanitizeText(formData.get("email")?.toString(), 120).toLowerCase();
  const phone = sanitizeText(formData.get("phone")?.toString(), 35);
  const volume = sanitizeText(formData.get("volume")?.toString(), 80);
  const grind = sanitizeText(formData.get("grind")?.toString(), 60);
  const message = sanitizeText(formData.get("message")?.toString(), 600);

  if (!name || !company || !email) {
    return {
      success: false,
      error: "Nombre, empresa o cafetería y correo son obligatorios.",
    };
  }

  if (!EMAIL_REGEX.test(email)) {
    return {
      success: false,
      error: "Por favor ingresa un correo electrónico válido.",
    };
  }

  try {
    const composedMessage = [
      volume ? `Volumen estimado: ${volume}` : "",
      grind ? `Molienda: ${grind}` : "",
      message,
    ]
      .filter(Boolean)
      .join(" | ");

    if (isDatabaseConfigured()) {
      try {
        await sql`
          INSERT INTO b2b_contacts (name, company, email, phone, message)
          VALUES (${name}, ${company}, ${email}, ${phone}, ${composedMessage});
        `;
        await createCustomer(
          {
            customerType: "CAFETERIA",
            commercialName: company,
            contactName: name,
            email,
            phone: phone || null,
            pipelineStage: "PROSPECTO",
            observations: composedMessage || null,
          },
          null
        );
      } catch (dbErr) {
        console.warn("[DB b2b_contacts] Fallback sin DB:", dbErr);
      }
    }

    const internalB2BRes = await sendB2BNotification({
      name,
      company,
      email,
      phone,
      volume,
      grind,
      message,
    });
    // Pausa breve de 600ms para respetar el rate limit de Resend (2 req/seg en plan gratuito)
    await new Promise((resolve) => setTimeout(resolve, 600));
    const customerB2BRes = await sendB2BConfirmation(email, name, company);

    return {
      success: true,
      emailStatus: {
        internalSent: internalB2BRes.success,
        customerSent: customerB2BRes.success,
        mock: Boolean(internalB2BRes.mock || customerB2BRes.mock),
        diagnostic:
          customerB2BRes.errorMessage || internalB2BRes.errorMessage || null,
      },
      message:
        "Solicitud enviada al correo de Selva Alta. Un representante se contactará en breve con los detalles y muestras.",
    };
  } catch (error) {
    console.error("[addB2BContact] Error guardando contacto B2B:", error);
    return {
      success: false,
      error: "Hubo un error al enviar tu consulta. Intenta nuevamente.",
    };
  }
}

/**
 * Adds email to inquiry list.
 */
export async function addContactToWaitlist(formData: FormData) {
  const email = sanitizeText(formData.get("email")?.toString(), 120).toLowerCase();
  const name = sanitizeText(formData.get("name")?.toString(), 100);

  if (!email || !EMAIL_REGEX.test(email)) {
    return {
      success: false,
      error: "Por favor ingresa un correo electrónico válido.",
    };
  }

  try {
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS waitlist (
          id SERIAL PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          name VARCHAR(255),
          source VARCHAR(50) DEFAULT 'club',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `;

      await sql`
        INSERT INTO waitlist (email, name, source)
        VALUES (${email}, ${name || null}, 'club')
        ON CONFLICT (email) DO NOTHING;
      `;
    } catch (dbErr) {
      console.warn("[DB waitlist] Fallback sin DB:", dbErr);
    }

    await sendWaitlistWelcome(email, name);

    return {
      success: true,
      message:
        "Correo registrado. Un representante de Selva Alta te enviará los detalles en breve.",
    };
  } catch (error) {
    console.error("[addContactToWaitlist] Error:", error);
    return {
      success: false,
      error: "Hubo un error al registrar tu correo. Intenta de nuevo.",
    };
  }
}
