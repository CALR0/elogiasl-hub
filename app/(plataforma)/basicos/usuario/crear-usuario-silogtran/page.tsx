import type { Metadata } from "next";
import Link from "next/link";
import { Wrench } from "lucide-react";
import { Encabezado } from "@/components/plataforma/encabezado";
import { requirePermiso } from "@/lib/auth";
import { CrearUsuario } from "./crear-usuario";

export const metadata: Metadata = { title: "Crear usuario Silogtran" };

export default async function CrearUsuarioSilogtranPage() {
  await requirePermiso("basicos.usuario.crear-usuario-silogtran");
  return (
    <div className="space-y-6">
      <Encabezado
        icono="crear-usuario"
        titulo="Crear usuario Silogtran"
        descripcion="Busca un conductor por documento y crea su usuario en Silogtran."
      />
      {/* Utilidad temporal: pasar a TRAFICO los usuarios viejos creados con
          SOLO CONSULTA. Se puede quitar cuando no queden candidatos. */}
      <Link
        href="/basicos/usuario/crear-usuario-silogtran/area-trafico"
        className="border-construccion/30 bg-construccion-bg text-construccion hover:bg-construccion-bg/80 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm transition-colors"
      >
        <Wrench className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div>
          <p className="font-semibold">
            Utilidad temporal: pasar a TRAFICO los usuarios viejos
          </p>
          <p className="text-construccion/85 mt-0.5 text-xs">
            Los conductores creados antes del 2026-12-23 tienen área «SOLO
            CONSULTA» y no ven el botón Grabar en el checklist. Haz clic para
            actualizarlos.
          </p>
        </div>
      </Link>
      <CrearUsuario />
    </div>
  );
}
