import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import FinancesClient from "@/components/admin/FinancesClient";

export default async function AdminFinancesPage() {
  const user = await requireAdminPageUser(["ADMIN"]);
  return (
    <AdminShell user={user}>
      <FinancesClient />
    </AdminShell>
  );
}
