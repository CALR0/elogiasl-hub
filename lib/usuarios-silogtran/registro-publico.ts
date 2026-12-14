import "server-only";
import { MODO_DEMO } from "@/lib/demo";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";
import { createAdminClient } from "@/lib/supabase/admin";
import { consultarConductor, crearUsuario } from "./servicio.ts";
import type { ResultadoRegistro, VistaConductor } from "./tipos.ts";

/*
 * Registro público del conductor (/registro-conductor, sin sesión): con su
 * documento, si ya existe como tercero Conductor en Silogtran, se le crea el
 * usuario con los mismos valores que en Básicos › Usuario › Crear usuario
 * Silogtran, o se le recuerda el que ya tiene.
 *
 * Es público: solo devuelve el primer nombre (nunca el nombre completo ni el
 * documento), limita intentos por documento, por IP y por hora, y cada intento
 * queda en Auditoría (conductor.registro). Dos solicitudes con el MISMO
 * documento no se procesan a la vez (candado en Postgres). Se apaga con
 * REGISTRO_CONDUCTOR_PUBLICO=false.
 */

export const ACTOR_REGISTRO = {
  id: "registro-conductor",
  email: "registro-conductor",
};

export const ACCION_REGISTRO = "conductor.registro";

export const registroPublicoActivo = () =>
  process.env.REGISTRO_CONDUCTOR_PUBLICO !== "false";

/**
 * Límites de intentos (protegen la cuenta de servicio y previenen abuso):
 *  - Por DOCUMENTO: 3 intentos por hora. Un conductor legítimo necesita a lo
 *    sumo 2–3 intentos (uno falla por digitar celular, lo corrige, listo).
 *  - Por IP: 15 cada 15 min. Alto porque muchas redes salen con NAT/CGNAT y
 *    conductores de la misma empresa comparten IP.
 *  - Total por hora: 300. Soporta onboardings masivos sin frenar legítimos.
 */
// El flujo normal son 2 POSTs por intento (preview + crear), así que subimos
// el límite para dar margen a reintentos legítimos (digitar celular dos veces,
// corregir, etc.) sin debilitar la protección contra abuso real.
const MAX_POR_DOCUMENTO = 10;
const VENTANA_DOCUMENTO_MIN = 60;
const MAX_POR_IP = 15;
const VENTANA_IP_MIN = 15;
const MAX_POR_HORA = 300;
/** Duración del candado por documento (debe cubrir preparar + crear en Silogtran). */
const CANDADO_DOCUMENTO_SEG = 45;

const MENSAJE_NO_ENCONTRADO =
  "No encontramos un conductor registrado con ese documento. Revisa el número o comunícate con tu coordinador en Elogia.";
const MENSAJE_NO_DISPONIBLE =
  "No podemos crear tu usuario automáticamente. Comunícate con tu coordinador en Elogia para completar tu registro.";
const MENSAJE_OCUPADO =
  "Ya estamos procesando una solicitud con este documento. Espera unos segundos y vuelve a intentarlo.";
const MENSAJE_PAUSA =
  "En este momento no podemos procesar registros. Intenta de nuevo más tarde o comunícate con tu coordinador en Elogia.";

const capitalizar = (palabra: string) =>
  palabra.charAt(0) + palabra.slice(1).toLowerCase();

const primerNombre = (nombre: string) =>
  capitalizar((nombre.split(/\s+/)[0] ?? "").trim());

/**
 * Primer apellido tomado del nombre completo de Silogtran. El formato típico
 * en Silogtran es "NOMBRE1 NOMBRE2 APELLIDO1 APELLIDO2" (4 tokens) o
 * "NOMBRE1 APELLIDO1 APELLIDO2" (3 tokens). Con 2 tokens asume "NOMBRE APELLIDO"
 * y devuelve el segundo. Con 1 o 0 tokens devuelve vacío.
 */
const primerApellido = (nombre: string) => {
  const partes = nombre.split(/\s+/).filter(Boolean);
  if (partes.length >= 4) return capitalizar(partes[2]);
  if (partes.length === 3) return capitalizar(partes[1]);
  if (partes.length === 2) return capitalizar(partes[1]);
  return "";
};

/**
 * ¿Se superó algún límite? Devuelve el motivo específico para distinguir "mismo
 * documento abusando" (su mensaje) vs "muchos intentos por IP" (otro mensaje).
 */
export async function excedeLimite(
  documento: string,
  ip: string | null,
): Promise<"documento" | "ip" | "hora" | null> {
  if (MODO_DEMO) return null;
  const admin = createAdminClient();
  const desde = (min: number) =>
    new Date(Date.now() - min * 60_000).toISOString();
  const contar = async (filtros: {
    minutos: number;
    ip?: string;
    entidadId?: string;
  }) => {
    let q = admin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("accion", ACCION_REGISTRO)
      .gte("created_at", desde(filtros.minutos));
    if (filtros.ip) q = q.eq("ip", filtros.ip);
    if (filtros.entidadId) q = q.eq("entidad_id", filtros.entidadId);
    const { count, error } = await q;
    if (error) {
      console.error("[registro-conductor] límite:", error.message);
      return Number.POSITIVE_INFINITY; // sin poder contar, se frena
    }
    return count ?? 0;
  };
  if (
    (await contar({
      entidadId: documento,
      minutos: VENTANA_DOCUMENTO_MIN,
    })) >= MAX_POR_DOCUMENTO
  )
    return "documento";
  if (
    ip &&
    (await contar({ ip, minutos: VENTANA_IP_MIN })) >= MAX_POR_IP
  )
    return "ip";
  if ((await contar({ minutos: 60 })) >= MAX_POR_HORA) return "hora";
  return null;
}

/** ¿La cuenta de servicio Silogtran está en pausa (por errores recientes)? */
export async function pausaActiva(): Promise<boolean> {
  if (MODO_DEMO) return false;
  const admin = createAdminClient();
  const { data } = await admin
    .from("silogtran_sesion")
    .select("pausa_hasta")
    .eq("id", 1)
    .maybeSingle();
  if (!data?.pausa_hasta) return false;
  return new Date(data.pausa_hasta).getTime() > Date.now();
}

/**
 * Ejecuta `fn` solo si no hay otra solicitud con el mismo documento en curso.
 * El candado se libera siempre (éxito o error) y tiene timeout en la BD para
 * que no quede huérfano si el proceso cae.
 */
async function conCandadoDocumento<T>(
  documento: string,
  fn: () => Promise<T>,
): Promise<T | { ocupado: true }> {
  if (MODO_DEMO) return fn();
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("silog_doc_tomar", {
    p_documento: documento,
    p_timeout_sec: CANDADO_DOCUMENTO_SEG,
  });
  if (error) {
    // Falla al tomar el candado: no bloquea la operación, se registra y sigue
    console.error("[registro-conductor] candado documento:", error.message);
    return fn();
  }
  if (data !== true) return { ocupado: true };
  try {
    return await fn();
  } finally {
    const { error: errRel } = await admin.rpc("silog_doc_liberar", {
      p_documento: documento,
    });
    if (errRel)
      console.error(
        "[registro-conductor] liberar documento:",
        errRel.message,
      );
  }
}

const esOcupado = <T>(r: T | { ocupado: true }): r is { ocupado: true } =>
  !!r && typeof r === "object" && "ocupado" in r && r.ocupado === true;

/**
 * Registra al conductor. El flujo normal son dos POSTs:
 *   1. POST sin `confirmar` → consulta Silogtran y devuelve `confirmar` con
 *      primer nombre, primer apellido y ciudad para que el conductor valide
 *      que es él. Si Silogtran no tiene su celular, `pideCelular=true` y el
 *      frontend añade el input al mismo tiempo que la confirmación.
 *   2. POST con `confirmar: true` (y celular si se pidió) → crea el usuario.
 *
 * Los estados terminales (`existente`, `no_verificado`, `no_disponible`,
 * `pausa`, `ocupado`, `error`) salen desde cualquiera de las dos llamadas sin
 * esperar la confirmación: no hay nada que confirmar cuando ya no se va a
 * crear nada. Devuelve también la vista completa de lo consultado para
 * Auditoría.
 */
export async function registrarConductor(
  documento: string,
  opciones: {
    /** Lo escribe el conductor solo si Silogtran no tiene su celular. */
    celular?: string;
    /** Falso (o ausente) = solo preview. True = crear el usuario. */
    confirmar?: boolean;
  } = {},
): Promise<{
  resultado: ResultadoRegistro;
  vista: VistaConductor | null;
  detalle?: string;
}> {
  const { celular, confirmar = false } = opciones;
  // Candado por documento: dos solicitudes con el mismo documento no corren a la vez
  const salida = await conCandadoDocumento(documento, async () => {
    if (await pausaActiva())
      return {
        resultado: {
          estado: "pausa" as const,
          mensaje: MENSAJE_PAUSA,
        },
        vista: null,
        detalle: "silogtran_sesion.pausa_hasta vigente",
      };

    let vista: VistaConductor;
    try {
      vista = await consultarConductor(ACTOR_REGISTRO, documento);
    } catch (e) {
      // No existe o hay varios terceros con ese documento: mismo mensaje
      if (
        e instanceof SilogtranError &&
        /no existe un tercero|varios terceros/i.test(e.message)
      )
        return {
          resultado: {
            estado: "no_verificado" as const,
            mensaje: MENSAJE_NO_ENCONTRADO,
          },
          vista: null,
          detalle: e.message,
        };
      // Pausa dinámica (la detecta sesión-servicio y la lanza durante la operación)
      if (
        e instanceof SilogtranError &&
        /en pausa|está ocupado iniciando sesión/i.test(e.message)
      )
        return {
          resultado: {
            estado: "pausa" as const,
            mensaje: MENSAJE_PAUSA,
          },
          vista: null,
          detalle: e.message,
        };
      throw e;
    }

    const nombre = primerNombre(vista.nombre);
    const apellido = primerApellido(vista.nombre);
    if (!vista.esConductor)
      return {
        resultado: {
          estado: "no_verificado" as const,
          mensaje: MENSAJE_NO_ENCONTRADO,
        },
        vista,
        detalle: "El tercero no es Conductor.",
      };
    if (vista.usuarioExistente?.codigo)
      return {
        resultado: {
          estado: "existente" as const,
          nombre,
          login: vista.usuarioExistente.login,
        },
        vista,
      };
    // Único impedimento permitido: que falte el celular (el conductor lo
    // puede escribir). Cualquier otro bloquea la creación automática.
    const soloFaltaCelular =
      vista.pideCelular && vista.impedimentos.length === 1;
    if (
      vista.usuarioExistente ||
      (vista.impedimentos.length && !soloFaltaCelular) ||
      !vista.login
    )
      return {
        resultado: {
          estado: "no_disponible" as const,
          mensaje: MENSAJE_NO_DISPONIBLE,
        },
        vista,
        detalle: vista.impedimentos.join(" "),
      };

    // Preview: mostrar los datos para que el conductor confirme que es él
    const preview = (aviso?: string) => ({
      resultado: {
        estado: "confirmar" as const,
        nombre,
        apellido,
        ciudad: vista.ciudad?.texto ?? null,
        pideCelular: soloFaltaCelular,
        ...(aviso && { aviso }),
      },
      vista,
    });

    if (!confirmar) return preview();

    // Confirmó: validamos celular si hace falta, si no, se lo volvemos a pedir
    if (soloFaltaCelular && !celular)
      return preview("Escribe tu número de celular para continuar.");

    // Los demás candidatos sirven como respaldo si entre esta consulta y la
    // grabación otro conductor con nombre similar toma el login elegido.
    const candidatosRespaldo = vista.candidatos.filter(
      (c) => c !== vista.login,
    );
    const { resultado: r } = await crearUsuario(
      ACTOR_REGISTRO,
      documento,
      vista.login,
      soloFaltaCelular ? celular : undefined,
      { candidatosRespaldo },
    );
    if (r.estado === "creado")
      return {
        resultado: {
          estado: "creado" as const,
          nombre,
          login: r.login,
          clave: r.clave,
        },
        vista,
      };
    if (r.estado === "existente")
      return {
        resultado: {
          estado: "existente" as const,
          nombre,
          login: r.login,
        },
        vista,
      };
    return {
      resultado: {
        estado: "no_disponible" as const,
        mensaje: MENSAJE_NO_DISPONIBLE,
      },
      vista,
      detalle: r.mensaje,
    };
  });

  if (esOcupado(salida))
    return {
      resultado: { estado: "ocupado", mensaje: MENSAJE_OCUPADO },
      vista: null,
      detalle: "candado documento activo",
    };

  return salida;
}
