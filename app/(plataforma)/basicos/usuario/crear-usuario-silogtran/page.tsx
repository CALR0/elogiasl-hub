import type { Metadata } from "next";
import Link from "next/link";
import { Wrench } from "lucide-react";
import { Encabezado } from "@/components/plataforma/encabezado";
import { requirePermiso } from "@/lib/auth";
import { CrearUsuario } from "./crear-usuario";

export const metadata: Metadata = { title: "Crear usuario Silogtran" };

export default async function CrearUsuarioSilogtranPage() {
  const usuario = await requirePermiso(
    "basicos.usuario.crear-usuario-silogtran",
  );
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <Encabezado
          icono="crear-usuario"
          titulo="Crear usuario Silogtran"
          descripcion="Busca un conductor por documento y crea su usuario en Silogtran."
        />
        {/* Enlace pequeño SOLO para superadmin: utilidad temporal para pasar
            a TRAFICO los usuarios viejos creados con SOLO CONSULTA. */}
        {usuario.rol.esSuperadmin && (
          <Link
            href="/basicos/usuario/crear-usuario-silogtran/area-trafico"
            className="text-muted-foreground hover:text-foreground mt-2 inline-flex shrink-0 items-center gap-1.5 text-xs transition-colors"
            title="Utilidad de administración: cambiar área a TRAFICO"
          >
            <Wrench className="size-3.5" aria-hidden />
            Cambiar área
          </Link>
        )}
      </div>
      <CrearUsuario />
    </div>
  );
}
