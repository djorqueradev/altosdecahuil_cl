"use client";

import { useState } from "react";
import { IconSync } from "@/components/icons";
import { syncNowAction } from "../actions";
import { useAdmin } from "./admin-provider";

/**
 * Un solo botón que lee al tiro los calendarios de Booking y Airbnb de las dos cabañas.
 * - "page": botón grande para la página de canales.
 * - "floating": botón flotante (Hoy y Calendario), sobre la barra inferior en el celular.
 */
export function SyncButton({
  variant = "page",
  lastSync,
}: {
  variant?: "page" | "floating";
  lastSync?: string | null;
}) {
  const { run } = useAdmin();
  const [syncing, setSyncing] = useState(false);
  const go = async () => {
    if (syncing) return;
    setSyncing(true);
    await run(syncNowAction);
    setSyncing(false);
  };
  const last = lastSync
    ? new Date(lastSync).toLocaleString("es-CL", {
        timeZone: "America/Santiago",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    : null;

  if (variant === "floating") {
    return (
      <>
        {/* Espacio para que el botón no tape lo último de la página */}
        <div aria-hidden className="h-16" />
        <button
          type="button"
          onClick={go}
          disabled={syncing}
          aria-label="Sincronizar Booking y Airbnb ahora"
          title={
            last
              ? `Última sincronización: ${last}`
              : "Sincronizar Booking y Airbnb"
          }
          className="fx-btn fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-4 z-30 flex h-12 items-center gap-2 rounded-full bg-amber pl-4 pr-5 text-sm font-bold text-amber-ink shadow-[0_10px_30px_-8px_rgba(0,0,0,.7)] disabled:opacity-80 md:bottom-7 md:right-7 md:h-[52px]"
        >
          <IconSync size={18} className={syncing ? "fx-spin" : ""} />
          <span className="flex flex-col items-start leading-tight">
            <span>{syncing ? "Sincronizando…" : "Sincronizar"}</span>
            {last && !syncing && (
              <span className="text-[10px] font-semibold opacity-70">
                Última: {last}
              </span>
            )}
          </span>
        </button>
      </>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <button
        type="button"
        onClick={go}
        disabled={syncing}
        className="fx-btn flex h-11 items-center gap-2 rounded-xl bg-amber px-5 text-sm font-bold text-amber-ink disabled:opacity-80"
      >
        <IconSync size={17} className={syncing ? "fx-spin" : ""} />
        {syncing
          ? "Sincronizando los 4 calendarios…"
          : "Sincronizar todo ahora"}
      </button>
      {last && (
        <span className="text-xs text-muted">
          Última sincronización: {last}
        </span>
      )}
    </div>
  );
}
