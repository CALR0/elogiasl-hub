"use client";

import { useState } from "react";
import {
  Check,
  ClipboardCheck,
  Copy,
  Download,
  Globe,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { ENLACES_CONDUCTOR } from "@/lib/usuarios-silogtran/tipos";

/*
 * Piezas compartidas por Crear usuario Silogtran (portal) y el registro
 * público del conductor: copiar credenciales y cómo hacer el checklist.
 */

export function useCopiar() {
  const [copiado, setCopiado] = useState(false);
  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sin permiso de portapapeles: el texto sigue visible para copiarlo a mano
    }
  };
  return { copiado, copiar };
}

export function BotonCopiar({
  texto,
  etiqueta,
}: {
  texto: string;
  etiqueta: string;
}) {
  const { copiado, copiar } = useCopiar();
  return (
    <button
      type="button"
      onClick={() => void copiar(texto)}
      aria-label={etiqueta}
      title={etiqueta}
      className="text-muted-foreground hover:bg-secondary hover:text-foreground inline-flex size-9 shrink-0 items-center justify-center rounded-md transition-colors"
    >
      {copiado ? (
        <Check className="text-primary size-4" aria-hidden />
      ) : (
        <Copy className="size-4" aria-hidden />
      )}
    </button>
  );
}

/** Usuario y contraseña (si se conoce) con botón de copiar. */
export function Credenciales({
  login,
  clave,
}: {
  login: string;
  clave?: string;
}) {
  const filas: [string, string][] = [["Usuario", login]];
  if (clave) filas.push(["Contraseña", clave]);
  return (
    <dl className="bg-card divide-y rounded-lg border text-sm">
      {filas.map(([k, v]) => (
        <div key={k} className="flex items-center gap-3 px-3 py-1">
          <dt className="text-muted-foreground w-24 shrink-0">{k}</dt>
          <dd className="min-w-0 flex-1 font-mono text-base break-all">{v}</dd>
          <BotonCopiar texto={v} etiqueta={`Copiar ${k.toLowerCase()}`} />
        </div>
      ))}
    </dl>
  );
}

/** Botón grande que abre una app o página externa. */
function BotonEnlace({
  href,
  icono: Icono,
  titulo,
  detalle,
}: {
  href: string;
  icono: LucideIcon;
  titulo: string;
  detalle: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group bg-card hover:border-primary/40 hover:bg-secondary flex items-center gap-3 rounded-xl border p-3 transition-colors"
    >
      <span className="bg-primary text-primary-foreground flex size-11 shrink-0 items-center justify-center rounded-lg">
        <Icono className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{titulo}</span>
        <span className="text-muted-foreground block text-xs">{detalle}</span>
      </span>
      <Download
        className="text-muted-foreground group-hover:text-primary size-4 shrink-0"
        aria-hidden
      />
    </a>
  );
}

/** Dónde hacer el checklist: apps de Android o la web (iPhone y computador). */
export function DondeChecklist() {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium">Si tienes Android</h3>
        <p className="text-muted-foreground text-xs">
          Descarga las apps e ingresa con tu usuario y contraseña.
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <BotonEnlace
            href={ENLACES_CONDUCTOR.appChecklist}
            icono={ClipboardCheck}
            titulo="App de checklist"
            detalle="Descargar en Google Play"
          />
          <BotonEnlace
            href={ENLACES_CONDUCTOR.appDespachos}
            icono={Truck}
            titulo="App de despachos"
            detalle="Descargar en Google Play"
          />
        </div>
      </div>
      <div>
        <h3 className="text-sm font-medium">Si tienes iPhone o computador</h3>
        <p className="text-muted-foreground text-xs">
          Haz el checklist preoperacional desde la web, con el mismo usuario y
          contraseña.
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <BotonEnlace
            href={ENLACES_CONDUCTOR.checklistWeb}
            icono={Globe}
            titulo="Checklist web"
            detalle="Abrir en el navegador"
          />
        </div>
      </div>
    </div>
  );
}
