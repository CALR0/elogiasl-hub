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

  if (await excedeLimite(ip)) {
    await registrarAuditoria({
      ...base,
      resultado: "denegado",
      detalle: { estado: "limite" },
    });
    return json(
      {
        estado: "limite",
        mensaje:
          "Hiciste muchos intentos seguidos. Espera unos minutos y vuelve a intentarlo.",
      },
      429,
    );
  }

  try {
    const {
      resultado: r,
      vista,
      detalle,
    } = await registrarConductor(documento, celular || undefined);
    await registrarAuditoria({
      ...base,
      resultado:
        r.estado === "creado" ||
        r.estado === "existente" ||
        r.estado === "pide_celular"
          ? "ok"
          : r.estado === "no_verificado"
            ? "denegado"
            : "error",
      // Sin la clave
      detalle: {
        estado: r.estado,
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
    return json(r);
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
