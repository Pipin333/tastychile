"use client";

import React from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";

export interface AdminFeedbackMsg {
  type: "ok" | "err";
  text: string;
}

/**
 * Renders both a subtle inline page alert and a fixed bottom-right floating toast
 * so confirmation and error messages are always immediately visible regardless of scroll position.
 */
export default function AdminFeedbackBanner({
  msg,
  onDismiss,
}: {
  msg: AdminFeedbackMsg | null;
  onDismiss?: () => void;
}) {
  if (!msg) return null;

  const isOk = msg.type === "ok";

  return (
    <>
      <div
        role={isOk ? "status" : "alert"}
        className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-start justify-between gap-3 ${
          isOk
            ? "bg-[#1E4D38]/10 border-[#1E4D38]/30 text-[#143326]"
            : "bg-[#9E2A2B]/10 border-[#9E2A2B]/30 text-[#9E2A2B]"
        }`}
      >
        <div className="flex items-start gap-2">
          {isOk ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#1E4D38]" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9E2A2B]" />
          )}
          <span>{msg.text}</span>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar notificación"
            className="opacity-70 hover:opacity-100 p-0.5 rounded shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div
        role={isOk ? "status" : "alert"}
        aria-live="polite"
        data-admin-toast={msg.type}
        className={`fixed bottom-5 right-5 z-50 max-w-md rounded-xl px-4 py-3.5 text-xs font-semibold shadow-xl border flex items-start gap-2.5 ${
          isOk
            ? "bg-[#143326] border-[#1E4D38] text-[#FAF6F0]"
            : "bg-[#9E2A2B] border-[#7D2021] text-white"
        }`}
      >
        {isOk ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#A9BFA8]" />
        ) : (
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-white" />
        )}
        <span className="leading-snug flex-1">{msg.text}</span>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar aviso"
            className="opacity-80 hover:opacity-100 p-0.5 rounded shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </>
  );
}
