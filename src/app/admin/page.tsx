import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import DashboardClient from "@/components/admin/DashboardClient";

export default async function AdminDashboardPage() {
  const user = await requireAdminPageUser(["ADMIN", "SOCIO", "OPERADOR"]);
  return (
    <AdminShell user={user}>
      <DashboardClient />
    </AdminShell>
  );
}
