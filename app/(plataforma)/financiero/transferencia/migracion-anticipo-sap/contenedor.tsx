"use client";

import { Repeat2, Shield } from "lucide-react";
import { useEstadoSesion } from "@/components/sesion/memoria-sesion";
import { cx } from "@/lib/utils";
import { MigradorAnticipos } from "./migrador-anticipos";
import { ReconstruirAnticipos } from "./reconstruir-anticipos";

type Modo = "migrar" | "reconstruir";

/**
 * Pestañas de Migración anticipo SAP: la migración normal (lee el Log de la
 * Interfaz) y la reconstrucción (lee la pantalla del consolidado cuando el
 * Log vino vacío). Ambas comparten el permiso del módulo y la auditoría.
 */
export function AnticiposContenedor({ simulado }: { simulado: boolean }) {
  const [modo, setModo] = useEstadoSesion<Modo>("anticipos.modo", "migrar");
  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Modo"
        className="bg-muted inline-flex rounded-lg p-1"
      >
        {(
          [
            ["migrar", "Migrar", Repeat2],
            ["reconstruir", "Reconstruir", Shield],
          ] as const
        ).map(([valor, texto, Icono]) => (
          <button
            key={valor}
            type="button"
            role="tab"
            aria-selected={modo === valor}
            onClick={() => setModo(valor)}
            className={cx(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors",
              modo === valor
                ? "bg-card shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icono className="size-4" aria-hidden />
            {texto}
          </button>
        ))}
      </div>
      {modo === "migrar" ? (
        <MigradorAnticipos simulado={simulado} />
      ) : (
        <ReconstruirAnticipos simulado={simulado} />
      )}
    </div>
  );
}
