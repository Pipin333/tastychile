import React from "react";
import { requireAdminPageUser } from "@/lib/admin-page-guard";
import AdminShell from "@/components/admin/AdminShell";
import PartnersClient from "@/components/admin/PartnersClient";

export default async function AdminPartnersPage() {
  const user = await requireAdminPageUser(["ADMIN", "SOCIO"]);
  return (
    <AdminShell user={user}>
      <PartnersClient
        userRole={user.role}
        userPartnerId={user.partnerId}
        canRegisterSettlements={user.canRegisterSettlements}
      />
    </AdminShell>
  );
}
