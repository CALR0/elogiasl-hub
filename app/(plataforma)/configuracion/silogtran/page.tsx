import type { Metadata } from "next";
import { Encabezado } from "@/components/plataforma/encabezado";
import { requirePermiso } from "@/lib/auth";
import { MODO_DEMO } from "@/lib/demo";
import {
  estadoCuentaServicio,
  type EstadoCuentaServicio,
} from "@/lib/silogtran/sesion-servicio";
import { CuentaSilogtran } from "./cuenta-silogtran";

export const metadata: Metadata = { title: "Cuenta Silogtran" };
export const dynamic = "force-dynamic";
// Reconectar puede abrir el navegador del firewall e iniciar sesión
export const maxDuration = 60;

const DEMO: EstadoCuentaServicio = {
  usuario: "UCONSULTA",
  origen: "plataforma",
  claveIlegible: false,
  cuentaActualizadaAt: "2026-12-30T15:00:00.000Z",
  cuentaActualizadaPor: "admin@elogia.co",
  sesionActiva: true,
  sesionActualizadaAt: "2026-12-31T13:20:00.000Z",
  pausaHasta: null,
  ultimoError: null,
  fallosSeguidos: 0,
  loginsHora: 1,
  loginsDia: 3,
  maxHora: 4,
  maxDia: 20,
};

export default async function CuentaSilogtranPage() {
  await requirePermiso("configuracion.silogtran");
  let estado: EstadoCuentaServicio | null = DEMO;
  let error = "";
  if (!MODO_DEMO) {
    try {
      estado = await estadoCuentaServicio();
    } catch (e) {
      estado = null;
      error = e instanceof Error ? e.message : "No se pudo leer la cuenta.";
    }
  }

  return (
    <div className="space-y-6">
      <Encabezado
        icono="cuenta-silogtran"
        titulo="Cuenta Silogtran"
        descripcion="Usuario y clave de la cuenta de servicio con la que la plataforma consulta Silogtran, y su sesión."
      />
      <CuentaSilogtran estado={estado} error={error} />
    </div>
  );
}
