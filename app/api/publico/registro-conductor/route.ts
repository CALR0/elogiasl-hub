import { headers } from "next/headers";
import { registrarAuditoria } from "@/lib/auditoria";
import { cuerpoJson, json } from "@/lib/api/guardia.ts";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";
import {
  ACCION_REGISTRO,
  ACTOR_REGISTRO,
  excedeLimite,
  registrarConductor,
  registroPublicoActivo,
} from "@/lib/usuarios-silogtran/registro-publico.ts";
import { normalizarDocumento } from "@/lib/usuarios-silogtran/servicio.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODULO = "basicos.usuario.crear-usuario-silogtran";

/**
 * Registro público del conductor (sin sesión; ver lib/usuarios-silogtran/
 * registro-publico.ts). Solo desde la propia página (mismo origen), con
 * límite de intentos y un evento de Auditoría por intento.
 */
export async function POST(req: Request) {
  if (!registroPublicoActivo())
    return json(
      {
        estado: "error",
        mensaje: "El registro de conductores no está disponible.",
      },
      404,
    );

  const origen = req.headers.get("origin");
  const host = req.headers.get("host");
  let mismoOrigen = false;
  try {
    mismoOrigen = !!origen && new URL(origen).host === host;
  } catch {
    mismoOrigen = false;
  }
  if (!mismoOrigen || req.headers.get("x-portal") !== "1")
    return json({ estado: "error", mensaje: "Solicitud no permitida." }, 403);

  const cuerpo = await cuerpoJson(req);
  const documento = normalizarDocumento(cuerpo?.documento);
  const celular = String(cuerpo?.celular ?? "").replace(/\D/g, "");
  const confirmar = cuerpo?.confirmar === true;
  if (!/^\d{5,15}$/.test(documento))
    return json(
      {
        estado: "error",
        mensaje: "Escribe tu número de documento, solo números.",
      },
      400,
    );
  if (celular && !/^3\d{9}$/.test(celular))
    return json(
      {
        estado: "error",
        mensaje: "Escribe tu celular de 10 dígitos (empieza por 3).",
      },
      400,
    );

  const h = await headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    null;
  const base = {
    actorId: null,
    actorEmail: ACTOR_REGISTRO.email,
    modulo: MODULO,
    accion: ACCION_REGISTRO,
    entidad: "tercero",
    entidadId: documento,
  };

  const motivoLimite = await excedeLimite(documento, ip);
  if (motivoLimite) {
    await registrarAuditoria({
      ...base,
      resultado: "denegado",
      detalle: { estado: "limite", motivo: motivoLimite },
    });
    return json(
      {
        estado: "limite",
        mensaje:
          motivoLimite === "documento"
            ? "Ya hiciste varios intentos con este documento. Espera un momento y vuelve a intentarlo."
            : motivoLimite === "ip"
              ? "Hubo muchos intentos desde tu red. Espera unos minutos y vuelve a intentarlo."
              : "El sistema está recibiendo muchas solicitudes. Espera unos minutos y vuelve a intentarlo.",
      },
      429,
    );
  }

  try {
    const {
      resultado: r,
      vista,
      detalle,
    } = await registrarConductor(documento, {
      celular: celular || undefined,
      confirmar,
    });
    // Mapea estado del flujo a resultado de Auditoría (ok / denegado / error)
    const resultadoAudit: "ok" | "denegado" | "error" =
      r.estado === "creado" ||
      r.estado === "existente" ||
      r.estado === "confirmar"
        ? "ok"
        : r.estado === "no_verificado" ||
            r.estado === "ocupado" ||
            r.estado === "pausa"
          ? "denegado"
          : "error";
    await registrarAuditoria({
      ...base,
      resultado: resultadoAudit,
      // Sin la clave
      detalle: {
        estado: r.estado,
        paso: confirmar ? "crear" : "preview",
        ...(r.estado === "creado" || r.estado === "existente"
          ? { login: r.login }
          : {}),
        ...(vista && {
          tercero_codigo: vista.terceroCodigo,
          nombre: vista.nombre,
          impedimentos: vista.impedimentos,
        }),
        ...(detalle && { motivo: detalle }),
        ...(celular && { celular_digitado: true }),
      },
    });
    // Códigos HTTP coherentes: 429 cuando se pide esperar, 503 cuando la
    // cuenta de servicio está en pausa, 200 cuando el flujo entregó respuesta.
    const http =
      r.estado === "ocupado" ? 429 : r.estado === "pausa" ? 503 : 200;
    return json(r, http);
  } catch (e) {
    const mensaje =
      e instanceof SilogtranError
        ? e.message
        : "No fue posible conectar con Silogtran.";
    if (!(e instanceof SilogtranError))
      console.error("[registro-conductor]", e);
    await registrarAuditoria({
      ...base,
      resultado: "error",
      detalle: { estado: "error", mensaje },
    });
    return json(
      {
        estado: "error",
        mensaje:
          "No pudimos completar tu registro en este momento. Intenta de nuevo en unos minutos.",
      },
      502,
    );
  }
}
