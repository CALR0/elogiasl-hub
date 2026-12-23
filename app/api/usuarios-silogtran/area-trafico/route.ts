import { registrarAuditoria } from "@/lib/auditoria";
import { autorizar, cuerpoJson, json } from "@/lib/api/guardia.ts";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";
import {
  actualizarArea,
  listarCandidatos,
  type CandidatoAreaTrafico,
} from "@/lib/usuarios-silogtran/area-trafico.ts";

export const runtime = "nodejs";
// Cada actualización de usuario toma ~2 s en Silogtran; damos margen para
// procesar pequeños lotes por llamada.
export const maxDuration = 60;

const MODULO = "basicos.usuario.crear-usuario-silogtran";

/** Utilidad solo para superadministradores. */
function soloSuperadmin(usuario: { rol: { esSuperadmin: boolean } }) {
  return usuario.rol.esSuperadmin
    ? null
    : json({ error: "Solicitud no permitida." }, 403);
}

/**
 * Utilidad temporal (SOLO superadmin) para pasar a TRAFICO los usuarios de
 * conductor que el HUB creó con SOLO CONSULTA. GET lista candidatos (desde
 * audit_logs); POST procesa un lote (los que vinieron en el body).
 */
export async function GET(req: Request) {
  const usuario = await autorizar(req, MODULO, "Crear usuario Silogtran");
  if (usuario instanceof Response) return usuario;
  const bloqueado = soloSuperadmin(usuario);
  if (bloqueado) return bloqueado;
  try {
    const candidatos = await listarCandidatos();
    return json({ candidatos });
  } catch (e) {
    console.error("[area-trafico/listar]", e);
    return json(
      { error: (e as Error).message || "Error leyendo audit_logs." },
      500,
    );
  }
}

export async function POST(req: Request) {
  const usuario = await autorizar(req, MODULO, "Crear usuario Silogtran");
  if (usuario instanceof Response) return usuario;
  const bloqueado = soloSuperadmin(usuario);
  if (bloqueado) return bloqueado;
  const cuerpo = await cuerpoJson(req);
  const candidatos = cuerpo?.candidatos as CandidatoAreaTrafico[] | undefined;
  if (!Array.isArray(candidatos) || !candidatos.length)
    return json({ error: "No hay usuarios seleccionados." }, 400);

  const actor = { id: usuario.id, email: usuario.email };
  const resultados = [];
  for (const c of candidatos) {
    try {
      const r = await actualizarArea(actor, c);
      resultados.push(r);
      await registrarAuditoria({
        actorId: usuario.id,
        actorEmail: usuario.email,
        modulo: MODULO,
        accion: "usuario_silogtran.actualizar_area",
        entidad: "usuario",
        entidadId: r.usuarioCodigo ?? c.login ?? "?",
        resultado:
          r.estado === "Actualizado"
            ? "ok"
            : r.estado === "YaTrafico"
              ? "denegado"
              : "error",
        detalle: {
          estado: r.estado,
          usuario_codigo: r.usuarioCodigo,
          login: r.login,
          nombre: r.nombre,
          tercero_codigo: c.terceroCodigo,
          origen: c.origen,
          area_anterior: r.areaAnterior,
          area_nueva: r.estado === "Actualizado" ? "TRAFICO" : null,
          mensaje: r.mensaje,
        },
      });
    } catch (e) {
      const conocido = e instanceof SilogtranError;
      if (!conocido) console.error("[area-trafico/actualizar]", e);
      const mensaje = conocido
        ? e.message
        : "Error inesperado al actualizar el usuario.";
      resultados.push({
        usuarioCodigo: c.usuarioCodigo,
        login: c.login,
        nombre: c.nombre,
        estado: "Error" as const,
        areaAnterior: null,
        mensaje,
      });
      await registrarAuditoria({
        actorId: usuario.id,
        actorEmail: usuario.email,
        modulo: MODULO,
        accion: "usuario_silogtran.actualizar_area",
        entidad: "usuario",
        entidadId: c.usuarioCodigo ?? c.login ?? "?",
        resultado: "error",
        detalle: { mensaje, origen: c.origen },
      });
    }
  }
  return json({ resultados });
}
