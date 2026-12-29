import { NextResponse } from "next/server";
import { getPublicProductOffering } from "@/lib/services/public-catalog";
import { handleApiError } from "@/lib/domain-errors";

export async function GET() {
  try {
    const offering = await getPublicProductOffering();
    return NextResponse.json({ product: offering });
  } catch (error) {
    return handleApiError(error);
  }
}
