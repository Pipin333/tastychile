import { redirect } from "next/navigation";
import { getCurrentUser, type SessionUser, type UserRole } from "./auth";

/**
 * Server Component guard verifying live DB session and role permissions for /admin routes.
 */
export async function requireAdminPageUser(
  allowedRoles?: UserRole[]
): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/admin/login");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    redirect("/admin");
  }
  return user;
}
