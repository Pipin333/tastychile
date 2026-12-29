"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import BellaDurmienteBackground from "@/components/BellaDurmienteBackground";
import { Lock, ArrowLeft } from "lucide-react";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo iniciar sesión.");
        setLoading(false);
        return;
      }
      router.push("/admin");
      router.refresh();
    } catch {
      setError("Error de conexión con el servidor.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#2A1B12] flex flex-col justify-center items-center px-4 py-12 relative">
      <BellaDurmienteBackground variant="home" />

      <div className="relative z-10 w-full max-w-md bg-[#FFFDF9]/95 backdrop-blur-md border border-[#DFD3C3] rounded-2xl p-6 sm:p-8 shadow-md">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-[#143326] flex items-center justify-center text-[#FAF6F0]">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-widest text-[#9E2A2B] font-semibold">
              Selva Alta Roasters
            </p>
            <h1 className="text-xl font-bold text-[#143326]">
              Panel de Administración
            </h1>
          </div>
        </div>

        <p className="text-sm text-[#4A3F35] mb-6 leading-relaxed">
          Acceso restringido para administración, socios comercializadores y
          operaciones.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-semibold text-[#143326] mb-1.5"
            >
              Correo electrónico
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@selvaalta.cl"
              disabled={loading}
              className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3.5 py-2.5 text-sm text-[#2A1B12] placeholder-[#6E5D4F] focus:outline-none focus:ring-2 focus:ring-[#9E2A2B]"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-[#143326] mb-1.5"
            >
              Contraseña
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              disabled={loading}
              className="w-full bg-[#FAF6F0] border border-[#DFD3C3] rounded-lg px-3.5 py-2.5 text-sm text-[#2A1B12] placeholder-[#6E5D4F] focus:outline-none focus:ring-2 focus:ring-[#9E2A2B]"
            />
          </div>

          {error && (
            <div className="bg-[#9E2A2B]/10 border border-[#9E2A2B]/30 rounded-lg px-3.5 py-2.5 text-xs font-semibold text-[#9E2A2B]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] font-semibold py-3 px-4 rounded-lg text-sm transition-colors duration-150 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9E2A2B]"
          >
            {loading ? "Verificando credenciales..." : "Ingresar al panel"}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#DFD3C3] flex items-center justify-between text-xs">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[#4A3F35] hover:text-[#143326] font-medium transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al sitio público
          </Link>
          <span className="font-mono text-[#6E5D4F]">selvaalta.cl</span>
        </div>
      </div>
    </div>
  );
}
