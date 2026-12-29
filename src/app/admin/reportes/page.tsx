import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import ReportsClient from "@/components/admin/ReportsClient";

export default async function AdminReportsPage() {
  const user = await requireAdminPageUser(["ADMIN", "SOCIO", "OPERADOR"]);
  return (
    <AdminShell user={user}>
      <ReportsClient userRole={user.role} />
    </AdminShell>
  );
}
