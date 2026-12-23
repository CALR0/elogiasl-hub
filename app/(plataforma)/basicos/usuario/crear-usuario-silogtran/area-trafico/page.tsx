import type { Metadata } from "next";
import { Encabezado } from "@/components/plataforma/encabezado";
import { requireSuperadmin } from "@/lib/auth";
import { ActualizarAreaTrafico } from "./actualizar-area-trafico";

export const metadata: Metadata = {
  title: "Actualizar área a TRAFICO",
};

/**
 * Utilidad temporal SOLO para superadmin: lista los conductores creados
 * desde el HUB con área SOLO CONSULTA y los pasa a TRAFICO. Los coordinadores
 * no la ven. Se puede borrar esta carpeta cuando ya no haya candidatos.
 */
export default async function ActualizarAreaTraficoPage() {
  await requireSuperadmin("basicos.usuario.crear-usuario-silogtran");
  return (
    <div className="space-y-6">
      <Encabezado
        icono="crear-usuario"
        titulo="Actualizar área a TRAFICO"
        descripcion="Utilidad temporal. Pasa a TRAFICO los usuarios de conductor que el HUB creó antes con SOLO CONSULTA, para que les aparezca el botón Grabar en el checklist de Silogtran."
      />
      <ActualizarAreaTrafico />
    </div>
  );
}
