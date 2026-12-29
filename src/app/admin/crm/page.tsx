import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import CrmClient from "@/components/admin/CrmClient";

export default async function AdminCrmPage() {
  const user = await requireAdminPageUser(["ADMIN", "OPERADOR"]);
  return (
    <AdminShell user={user}>
      <CrmClient />
    </AdminShell>
  );
}
