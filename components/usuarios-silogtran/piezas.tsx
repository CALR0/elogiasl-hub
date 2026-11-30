"use client";

import { useState } from "react";
import {
  BookOpen,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  Globe,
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
    <div className="space-y-5 text-center">
      <div>
        <h3 className="text-sm font-medium">Si tienes Android</h3>
        <p className="text-muted-foreground text-xs">
          Descarga la app e ingresa con tu usuario y contraseña.
        </p>
        <div className="mx-auto mt-2 max-w-xs text-left">
          <BotonEnlace
            href={ENLACES_CONDUCTOR.appChecklist}
            icono={ClipboardCheck}
            titulo="App de checklist"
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
        <div className="mx-auto mt-2 max-w-xs text-left">
          <BotonEnlace
            href={ENLACES_CONDUCTOR.checklistWeb}
            icono={Globe}
            titulo="Checklist web"
            detalle="Abrir en el navegador"
          />
        </div>
      </div>
      <div>
        <h3 className="text-sm font-medium">¿Cómo se hace el checklist?</h3>
        <p className="text-muted-foreground text-xs">
          Guía paso a paso para el conductor, en PDF.
        </p>
        <div className="mx-auto mt-2 max-w-xs text-left">
          <BotonEnlace
            href={ENLACES_CONDUCTOR.manualChecklist}
            icono={BookOpen}
            titulo="Manual proceso checklist"
            detalle="Abrir o descargar PDF"
          />
        </div>
      </div>
    </div>
  );
}
