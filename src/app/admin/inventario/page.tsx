import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import InventoryClient from "@/components/admin/InventoryClient";

export default async function AdminInventoryPage() {
  const user = await requireAdminPageUser(["ADMIN", "OPERADOR"]);
  return (
    <AdminShell user={user}>
      <InventoryClient userRole={user.role} />
    </AdminShell>
  );
}
