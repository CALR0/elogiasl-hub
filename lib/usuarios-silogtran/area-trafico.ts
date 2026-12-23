import "server-only";
import { createAdminClient } from "@/lib/supabase/admin.ts";
import { conSilogtran, type Actor } from "@/lib/silogtran/sesion-servicio.ts";
import {
  VALORES_USUARIO,
  areaActual,
  asignacionesUsuario,
  camposCambioArea,
  grabadoRechazado,
  mensajesRespuesta,
} from "./datos.ts";

/*
 * Utilidad temporal (2026-12-23): los usuarios de conductores creados antes
 * desde el HUB quedaron con área "SOLO CONSULTA" (area_codigo=0). Con ese área
 * no les sale el botón "Grabar" en el checklist de Silogtran. Esta utilidad
 * los lista (desde audit_logs) y los pasa a "TRAFICO" (area_codigo=2) uno a
 * uno con la cuenta de servicio. Idempotente: si el área ya es 2 lo marca como
 * "YaTrafico" y no toca nada.
 *
 * Se puede borrar este archivo + la ruta `/area-trafico` cuando la migración
 * esté hecha.
 */

export interface CandidatoAreaTrafico {
  usuarioCodigo: string | null;
  login: string | null;
  nombre: string | null;
  terceroCodigo: string | null;
  creadoEn: string;
  origen: "coordinador" | "publico";
}

/**
 * Lista los conductores creados desde el HUB (audit_logs), deduplicando por
 * usuario_codigo (coordinador) o por login+tercero (público, no siempre trae
 * usuario_codigo). Devuelve máx `limite` entradas, de más antigua a más nueva.
 */
export async function listarCandidatos(
  limite = 1000,
): Promise<CandidatoAreaTrafico[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("audit_logs")
    .select("accion, resultado, detalle, created_at")
    .in("accion", ["usuario_silogtran.crear", "conductor.registro"])
    .eq("resultado", "ok")
    .order("created_at", { ascending: true })
    .limit(limite * 2); // margen para dedupe
  if (error) throw new Error(`No se pudo leer audit_logs: ${error.message}`);

  const vistos = new Set<string>();
  const salida: CandidatoAreaTrafico[] = [];
  for (const row of (data ?? []) as Array<{
    accion: string;
    detalle: Record<string, unknown> | null;
    created_at: string;
  }>) {
    const d = row.detalle ?? {};
    const estado = String(d.estado ?? "");
    if (estado !== "creado") continue; // solo los nuevos, no los "existente"

    const usuarioCodigo =
      (d.usuario_codigo as string | undefined) ??
      (d.usuarioCodigo as string | undefined) ??
      null;
    const login = (d.login as string | undefined) ?? null;
    const terceroCodigo =
      (d.tercero_codigo as string | undefined) ??
      (d.terceroCodigo as string | undefined) ??
      null;
    const nombre = (d.nombre as string | undefined) ?? null;

    // Clave de dedupe: preferimos usuario_codigo (exacto); si no, login
    const clave = usuarioCodigo
      ? `u:${usuarioCodigo}`
      : login && terceroCodigo
        ? `lt:${login}|${terceroCodigo}`
        : login
          ? `l:${login}`
          : null;
    if (!clave || vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push({
      usuarioCodigo,
      login,
      nombre,
      terceroCodigo,
      creadoEn: row.created_at,
      origen: row.accion === "usuario_silogtran.crear" ? "coordinador" : "publico",
    });
    if (salida.length >= limite) break;
  }
  return salida;
}

export interface ResultadoActualizacion {
  usuarioCodigo: string | null;
  login: string | null;
  nombre: string | null;
  estado: "Actualizado" | "YaTrafico" | "NoEncontrado" | "Error";
  areaAnterior: string | null;
  mensaje: string;
}

/**
 * Para un candidato: ubica el usuario en Silogtran (por usuario_codigo si lo
 * tenemos, si no por login o por tercero), verifica el área actual y, si está
 * en "0" (SOLO CONSULTA), la pasa a "2" (TRAFICO) grabando el formulario con
 * el motivo "Actualizacion area a TRAFICO". Deja el usuario ACTIVO.
 */
export async function actualizarArea(
  actor: Actor,
  c: CandidatoAreaTrafico,
): Promise<ResultadoActualizacion> {
  const base = {
    usuarioCodigo: c.usuarioCodigo,
    login: c.login,
    nombre: c.nombre,
    areaAnterior: null as string | null,
  };
  return conSilogtran(actor, async (cli) => {
    // 1. Resolver usuario_codigo si no lo tenemos
    let codigo = c.usuarioCodigo;
    if (!codigo && c.login) {
      const u = await cli.buscarUsuario({ login: c.login });
      if (u?.codigo) codigo = u.codigo;
    }
    if (!codigo && c.terceroCodigo) {
      const u = await cli.buscarUsuario({ terceroCodigo: c.terceroCodigo });
      if (u?.codigo) codigo = u.codigo;
    }
    if (!codigo)
      return {
        ...base,
        estado: "NoEncontrado",
        mensaje: "No se encontró el usuario en Silogtran (ni por código ni por login/tercero).",
      };

    // 2. Abrir ficha y verificar área actual
    const antes = await cli.fichaUsuario(codigo);
    const area = areaActual(antes);
    if (area === VALORES_USUARIO.areaTrafico)
      return {
        ...base,
        usuarioCodigo: codigo,
        areaAnterior: area,
        estado: "YaTrafico",
        mensaje: "El usuario ya tenía TRAFICO; no se tocó.",
      };
    if (!area)
      return {
        ...base,
        usuarioCodigo: codigo,
        estado: "Error",
        mensaje: "No se pudo leer el área actual del usuario.",
      };

    // 3. Grabar el cambio (reusa cambiarClaveUsuario, misma mecánica de edición)
    const r = await cli.cambiarClaveUsuario(codigo, camposCambioArea);
    if (grabadoRechazado(r.html)) {
      const mensajes = mensajesRespuesta(r.html);
      return {
        ...base,
        usuarioCodigo: codigo,
        areaAnterior: area,
        estado: "Error",
        mensaje:
          mensajes[0] ??
          "Silogtran rechazó el cambio de área. Revisa en Básicos › Usuario.",
      };
    }

    // 4. Verificación: releer ficha y confirmar que quedó en TRAFICO + ACTIVO
    const despues = await cli.fichaUsuario(codigo);
    const nueva = areaActual(despues);
    const asg = asignacionesUsuario(despues);
    if (nueva !== VALORES_USUARIO.areaTrafico)
      return {
        ...base,
        usuarioCodigo: codigo,
        areaAnterior: area,
        estado: "Error",
        mensaje: `Silogtran no aplicó el cambio: el área quedó en "${nueva || "desconocido"}".`,
      };
    const avisoEstado =
      asg.estado !== "ACTIVO"
        ? ` El usuario quedó en estado ${asg.estado || "desconocido"}: márcalo ACTIVO en Silogtran.`
        : "";
    return {
      ...base,
      usuarioCodigo: codigo,
      areaAnterior: area,
      estado: "Actualizado",
      mensaje: `Área actualizada a TRAFICO (antes era código "${area}").${avisoEstado}`,
    };
  });
}
