import type { Metadata } from "next";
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
      <CrearUsuario />
    </div>
  );
}
