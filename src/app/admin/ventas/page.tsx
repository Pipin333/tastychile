import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import SalesClient from "@/components/admin/SalesClient";

export default async function AdminSalesPage() {
  const user = await requireAdminPageUser(["ADMIN", "SOCIO", "OPERADOR"]);
  return (
    <AdminShell user={user}>
      <SalesClient userRole={user.role} userPartnerId={user.partnerId} />
    </AdminShell>
  );
}
