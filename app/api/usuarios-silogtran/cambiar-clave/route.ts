import { registrarAuditoria } from "@/lib/auditoria";
import { autorizar, cuerpoJson, json } from "@/lib/api/guardia.ts";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";
import {
  excedeLimiteCoordinador,
  MENSAJE_LIMITE_COORDINADOR,
} from "@/lib/usuarios-silogtran/limite.ts";
import {
  cambiarClave,
  normalizarDocumento,
} from "@/lib/usuarios-silogtran/servicio.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODULO = "basicos.usuario.crear-usuario-silogtran";

/**
 * Cambia la clave del usuario de Silogtran de un conductor (la pantalla pide
 * confirmación). Sin `clave` usa la clave por defecto. Un evento en
 * Auditoría, nunca con la clave.
 */
export async function POST(req: Request) {
  const usuario = await autorizar(req, MODULO, "Crear usuario Silogtran");
  if (usuario instanceof Response) return usuario;

  const cuerpo = await cuerpoJson(req);
  const documento = normalizarDocumento(cuerpo?.documento);
  const clave = typeof cuerpo?.clave === "string" ? cuerpo.clave.trim() : "";
  if (!/^\d{5,15}$/.test(documento))
    return json({ error: "Número de documento no válido." }, 400);
  if (clave.length > 60) return json({ error: "Clave no válida." }, 400);

  const base = {
    actorId: usuario.id,
    actorEmail: usuario.email,
    modulo: MODULO,
    accion: "usuario_silogtran.cambiar_clave",
    entidad: "tercero",
    entidadId: documento,
  };

  if (
    await excedeLimiteCoordinador(usuario.id, "usuario_silogtran.cambiar_clave")
  ) {
    await registrarAuditoria({
      ...base,
      resultado: "denegado",
      detalle: { estado: "limite" },
    });
    return json(
      { estado: "error", mensaje: MENSAJE_LIMITE_COORDINADOR },
      429,
    );
  }

  try {
    const { resultado: r, tercero } = await cambiarClave(
      { id: usuario.id, email: usuario.email },
      documento,
      clave || undefined,
    );
    await registrarAuditoria({
      ...base,
      resultado: r.estado === "cambiada" ? "ok" : "error",
      detalle: {
        estado: r.estado,
        clave: clave ? "escrita" : "por defecto",
        ...(tercero && { tercero_codigo: tercero }),
        ...(r.estado === "cambiada"
          ? {
              usuario_codigo: r.usuarioCodigo,
              login: r.login,
              estado_anterior: r.estadoAnterior,
              estado_usuario: r.estadoUsuario,
              ...(r.aviso && { aviso: r.aviso }),
            }
          : {
              mensaje: r.mensaje,
              ...(r.detalles?.length && { detalles: r.detalles }),
            }),
      },
    });
    return json(r);
  } catch (e) {
    const mensaje =
      e instanceof SilogtranError
        ? e.message
        : "No fue posible conectar con Silogtran.";
    if (!(e instanceof SilogtranError))
      console.error("[usuarios-silogtran/cambiar-clave]", e);
    await registrarAuditoria({
      ...base,
      resultado: "error",
      detalle: { mensaje },
    });
    return json(
      {
        estado: "error",
        mensaje: `${mensaje} Revisa en Silogtran si la clave cambió antes de reintentar.`,
      },
      502,
    );
  }
}
