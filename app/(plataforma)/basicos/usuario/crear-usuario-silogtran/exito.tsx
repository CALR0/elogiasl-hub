"use client";

import { Check, CircleCheck, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Credenciales,
  DondeChecklist,
  useCopiar,
} from "@/components/usuarios-silogtran/piezas";
import {
  ENLACES_CONDUCTOR,
  type ResultadoCreacion,
} from "@/lib/usuarios-silogtran/tipos";

type Creado = Extract<ResultadoCreacion, { estado: "creado" }>;

/** Mensaje listo para enviarle al conductor (WhatsApp, correo…). */
export function mensajeConductor(r: Creado) {
  const primero = r.nombre.split(" ")[0] ?? "";
  const nombre = primero.charAt(0) + primero.slice(1).toLowerCase();
  const origen =
    typeof window !== "undefined" ? window.location.origin : "";
  return [
    `Hola ${nombre}, ya tienes usuario en Silogtran.`,
    "",
    `Usuario: ${r.login}`,
    `Contraseña: ${r.clave}`,
    "",
    `App de checklist (Android): ${ENLACES_CONDUCTOR.appChecklist}`,
    "",
    "¿iPhone o computador? Haz el checklist preoperacional en la web con tu usuario y contraseña:",
    ENLACES_CONDUCTOR.checklistWeb,
    "",
    `Manual proceso checklist (PDF): ${origen}${ENLACES_CONDUCTOR.manualChecklist}`,
  ].join("\n");
}

/** Pantalla de éxito: credenciales y lo que el conductor necesita para empezar. */
export function Exito({ r }: { r: Creado }) {
  const { copiado, copiar } = useCopiar();
  return (
    <div
      role="status"
      className="border-primary/25 bg-primary/5 space-y-5 rounded-xl border p-5"
    >
      <div className="flex items-start gap-3">
        <CircleCheck
          className="text-primary mt-0.5 size-6 shrink-0"
          aria-hidden
        />
        <div>
          <p className="font-semibold">Usuario creado con éxito</p>
          <p className="text-muted-foreground text-sm">
            ID en Silogtran: {r.usuarioCodigo}
          </p>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-medium">Credenciales</h3>
        <Credenciales login={r.login} clave={r.clave} />
      </div>

      <DondeChecklist />

      <Button
        type="button"
        variante="secundario"
        onClick={() => void copiar(mensajeConductor(r))}
      >
        {copiado ? (
          <Check className="size-4" aria-hidden />
        ) : (
          <Copy className="size-4" aria-hidden />
        )}
        {copiado ? "Mensaje copiado" : "Copiar mensaje para el conductor"}
      </Button>
    </div>
  );
}
