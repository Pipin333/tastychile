import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/domain-errors";
import {
  getActivePricing,
  getPricingHistory,
  updatePricingPolicy,
} from "@/lib/services/pricing";

const updatePricingSchema = z.object({
  productId: z.string().uuid().optional(),
  regularPriceClp: z.number().positive(),
  promoPriceClp: z.number().positive().nullable(),
  promoActive: z.boolean(),
  pack1kgPriceClp: z.number().positive().nullable().optional(),
  pack3kgPriceClp: z.number().positive().nullable().optional(),
  promoStartsAt: z.string().datetime().nullable().optional(),
  promoEndsAt: z.string().datetime().nullable().optional(),
  reason: z.string().max(400).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN", "SOCIO", "OPERADOR"]);
    const pricing = await getActivePricing();
    const history =
      user.role === "ADMIN" ? await getPricingHistory(pricing.productId) : [];
    return NextResponse.json({ pricing, history });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuth(request, ["ADMIN"]);
    const body = await request.json();
    const parsed = updatePricingSchema.parse(body);

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;

    const updated = await updatePricingPolicy(parsed, user, ipAddress);
    const history = await getPricingHistory(updated.productId);

    try {
      revalidatePath("/");
      revalidatePath("/club");
      revalidatePath("/b2b");
    } catch {
      // Safe outside Next.js request lifecycle (e.g. unit tests)
    }

    return NextResponse.json({ pricing: updated, history });
  } catch (error) {
    return handleApiError(error);
  }
}
