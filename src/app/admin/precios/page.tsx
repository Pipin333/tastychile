import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import PricingAndSecurityClient from "@/components/admin/PricingAndSecurityClient";

export default async function AdminPricingPage() {
  const user = await requireAdminPageUser(["ADMIN"]);
  return (
    <AdminShell user={user}>
      <PricingAndSecurityClient />
    </AdminShell>
  );
}
