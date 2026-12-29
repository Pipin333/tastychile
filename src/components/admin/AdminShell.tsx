"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  Users,
  ShoppingBag,
  Building2,
  Wallet,
  Tag,
  FileSpreadsheet,
  LogOut,
  Menu,
  X,
  ExternalLink,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Array<SessionUser["role"]>;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    label: "Dashboard",
    icon: LayoutDashboard,
    roles: ["ADMIN", "SOCIO", "OPERADOR"],
  },
  {
    href: "/admin/inventario",
    label: "Inventario y Lotes",
    icon: Package,
    roles: ["ADMIN", "OPERADOR"],
  },
  {
    href: "/admin/socios",
    label: "Socios y Consignación",
    icon: Users,
    roles: ["ADMIN", "SOCIO"],
  },
  {
    href: "/admin/ventas",
    label: "Ventas y Pedidos",
    icon: ShoppingBag,
    roles: ["ADMIN", "SOCIO", "OPERADOR"],
  },
  {
    href: "/admin/crm",
    label: "CRM y Clientes B2B",
    icon: Building2,
    roles: ["ADMIN", "OPERADOR"],
  },
  {
    href: "/admin/finanzas",
    label: "Costos y Finanzas",
    icon: Wallet,
    roles: ["ADMIN"],
  },
  {
    href: "/admin/precios",
    label: "Precios y Seguridad",
    icon: Tag,
    roles: ["ADMIN"],
  },
  {
    href: "/admin/reportes",
    label: "Reportes y Exportación",
    icon: FileSpreadsheet,
    roles: ["ADMIN", "SOCIO", "OPERADOR"],
  },
];

export default function AdminShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  const roleBadgeLabel =
    user.role === "ADMIN"
      ? "Administrador"
      : user.role === "SOCIO"
        ? "Socio Comercial"
        : "Operador";

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#2A1B12] flex flex-col lg:flex-row">
      {/* Mobile top bar */}
      <header className="lg:hidden sticky top-0 z-40 bg-[#143326] text-[#FAF6F0] border-b border-[#1E4D38] px-4 h-14 flex items-center justify-between">
        <Link href="/admin" className="font-bold text-sm tracking-tight">
          Selva Alta · Gestión
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 rounded-md hover:bg-[#1E4D38] transition-colors"
          aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Sidebar (desktop fixed, mobile overlay) */}
      <aside
        className={`${
          mobileOpen ? "fixed inset-y-0 left-0 z-50 flex" : "hidden"
        } lg:flex lg:sticky lg:top-0 lg:h-screen w-64 flex-shrink-0 bg-[#143326] text-[#FAF6F0] border-r border-[#1E4D38] flex-col justify-between`}
      >
        <div className="p-5 space-y-6 overflow-y-auto">
          <div className="flex items-center justify-between">
            <Link href="/admin" className="block">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#A9BFA8] block">
                Plataforma ERP / POS
              </span>
              <span className="text-base font-bold text-[#FAF6F0] tracking-tight">
                Selva Alta Roasters
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 rounded hover:bg-[#1E4D38]"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-[#1E4D38]/70 border border-[#2D6A4F]/60 rounded-xl p-3">
            <p className="text-xs font-semibold text-[#FAF6F0] truncate">
              {user.name}
            </p>
            <p className="text-[11px] text-[#D5CBB8] truncate">{user.email}</p>
            <span className="inline-block mt-2 font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-[#9E2A2B] text-white font-semibold">
              {roleBadgeLabel}
            </span>
          </div>

          <nav className="space-y-1" aria-label="Navegación administrativa">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 ${
                    isActive
                      ? "bg-[#FAF6F0] text-[#143326] font-semibold shadow-sm"
                      : "text-[#E6DEC8] hover:bg-[#1E4D38] hover:text-white"
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 flex-shrink-0 ${
                      isActive ? "text-[#9E2A2B]" : "text-[#A9BFA8]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#1E4D38] space-y-2">
          <Link
            href="/"
            className="flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-[#D5CBB8] hover:bg-[#1E4D38] hover:text-white transition-colors"
          >
            <span>Ver sitio público</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#FAF6F0] bg-[#9E2A2B]/85 hover:bg-[#9E2A2B] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
        {children}
      </main>
    </div>
  );
}
