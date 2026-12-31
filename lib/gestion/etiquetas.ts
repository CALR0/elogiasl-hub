import { buscarPorSegmentos, MODULOS } from "@/lib/modulos";

/**
 * Textos legibles de los códigos de auditoría. Al registrar una acción nueva
 * (p. ej. al migrar SMA o FVE-C), agrega aquí su etiqueta.
 */
export const ACCIONES_AUDITORIA: Record<string, string> = {
  "sesion.iniciar": "Inició sesión",
  "sesion.cerrar": "Cerró sesión",
  "sesion.inactividad": "Sesión cerrada por inactividad",
  "sesion.fallida": "Inicio de sesión fallido",
  "sesion.denegada": "Inicio de sesión denegado",
  "acceso.denegado": "Acceso denegado",
  "rol.crear": "Creó un rol",
  "rol.editar": "Editó un rol",
  "rol.activar": "Activó un rol",
  "rol.inactivar": "Inactivó un rol",
  "usuario.crear": "Creó un usuario",
  "usuario.editar": "Editó un usuario",
  "usuario.activar": "Activó un usuario",
  "usuario.inactivar": "Inactivó un usuario",
  "usuario.accesos": "Cambió los accesos individuales de un usuario",
  "auditoria.exportar": "Exportó logs",
  "anticipo.migrar": "Migró un anticipo a SAP",
  "anticipo.reconstruir":
    "Reconstruyó un anticipo desde Silogtran (sin payload en el Log)",
  "ficha.consultar": "Consultó una ficha técnica",
  "ficha.exportar": "Exportó fichas a Excel",
  "silogtran.sesion": "Inició sesión en Silogtran (cuenta de servicio)",
  "silogtran.reconectar":
    "Reconectó la sesión de la cuenta de servicio de Silogtran",
  "silogtran.cuenta": "Cambió la cuenta de servicio de Silogtran",
  "silogtran.cuenta_entorno":
    "Volvió a usar la cuenta de servicio de Silogtran del entorno",
  "sicetac.calcular": "Calculó el SICETAC de un manifiesto",
  "manifiesto.expedir": "Expidió un manifiesto ante el Ministerio",
  "cumplido.migrar": "Migró un cumplido al RNDC",
  "usuario_silogtran.consultar":
    "Consultó un conductor para crear su usuario en Silogtran",
  "usuario_silogtran.cambiar_clave":
    "Cambió la clave del usuario de un conductor en Silogtran",
  "usuario_silogtran.actualizar_area":
    "Pasó el área del usuario de un conductor a TRAFICO",
  "conductor.registro": "Registro público de un conductor (usuario Silogtran)",
  "usuario_silogtran.crear": "Creó el usuario de un conductor en Silogtran",
  "trafico.consultar": "Consultó un vehículo o viaje en Control T",
  "estudio.solicitar": "Solicitó un estudio",
  "estudio.consulta": "Resultado de una consulta de estudio",
  "estudio.reporte": "Vio o descargó el reporte de un estudio",
  "estudio.relanzar": "Relanzó una consulta de estudio",
  "estudio.aprobar": "Aprobó un estudio",
  "estudio.rechazar": "Rechazó un estudio",
};

export const etiquetaAccion = (codigo: string) =>
  ACCIONES_AUDITORIA[codigo] ?? codigo;

/** "Financiero › Transferencia › Migración anticipo SAP" para una clave. */
export function etiquetaModulo(clave: string | null) {
  if (!clave) return "—";
  if (clave === "sesion") return "Sesión";
  const hallado = buscarPorSegmentos(clave.split("."));
  if (!hallado) return clave;
  return [...hallado.ancestros, hallado.nodo].map((n) => n.nombre).join(" › ");
}

/** Opciones del filtro de módulo: módulos raíz y sus hojas. */
export const OPCIONES_MODULO: ReadonlyArray<{ valor: string; texto: string }> =
  [
    { valor: "sesion", texto: "Sesión" },
    ...MODULOS.map((m) => ({ valor: m.clave, texto: m.nombre })),
  ];
