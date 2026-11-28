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
 * documento), limita intentos por IP y por hora, y cada intento queda en
 * Auditoría (conductor.registro). Se apaga con REGISTRO_CONDUCTOR_PUBLICO=false.
 */

export const ACTOR_REGISTRO = {
  id: "registro-conductor",
  email: "registro-conductor",
};

export const ACCION_REGISTRO = "conductor.registro";

export const registroPublicoActivo = () =>
  process.env.REGISTRO_CONDUCTOR_PUBLICO !== "false";

/** Intentos permitidos: por IP cada 15 min y en total por hora (protege la cuenta de servicio). */
const MAX_POR_IP = 5;
const MAX_POR_HORA = 60;

const MENSAJE_NO_ENCONTRADO =
  "No encontramos un conductor registrado con ese documento. Revisa el número o comunícate con tu coordinador en Elogia.";
const MENSAJE_NO_DISPONIBLE =
  "No podemos crear tu usuario automáticamente. Comunícate con tu coordinador en Elogia para completar tu registro.";

const primerNombre = (nombre: string) => {
  const p = nombre.split(" ")[0] ?? "";
  return p.charAt(0) + p.slice(1).toLowerCase();
};

/** ¿Se superó el límite de intentos? Se cuenta sobre Auditoría (ya guarda la IP). */
export async function excedeLimite(ip: string | null): Promise<boolean> {
  if (MODO_DEMO) return false;
  const admin = createAdminClient();
  const desde = (min: number) =>
    new Date(Date.now() - min * 60_000).toISOString();
  const contar = async (filtro: { ip?: string; minutos: number }) => {
    let q = admin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("accion", ACCION_REGISTRO)
      .gte("created_at", desde(filtro.minutos));
    if (filtro.ip) q = q.eq("ip", filtro.ip);
    const { count, error } = await q;
    if (error) {
      console.error("[registro-conductor] límite:", error.message);
      return Number.POSITIVE_INFINITY; // sin poder contar, se frena
    }
    return count ?? 0;
  };
  if (ip && (await contar({ ip, minutos: 15 })) >= MAX_POR_IP) return true;
  return (await contar({ minutos: 60 })) >= MAX_POR_HORA;
}

/**
 * Registra al conductor. Devuelve lo que ve él y, para Auditoría, la vista
 * completa de lo consultado.
 */
export async function registrarConductor(
  documento: string,
  /** Lo escribe el conductor solo si Silogtran no tiene su celular. */
  celular?: string,
): Promise<{
  resultado: ResultadoRegistro;
  vista: VistaConductor | null;
  detalle?: string;
}> {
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
        resultado: { estado: "no_verificado", mensaje: MENSAJE_NO_ENCONTRADO },
        vista: null,
        detalle: e.message,
      };
    throw e;
  }

  const nombre = primerNombre(vista.nombre);
  if (!vista.esConductor)
    return {
      resultado: { estado: "no_verificado", mensaje: MENSAJE_NO_ENCONTRADO },
      vista,
      detalle: "El tercero no es Conductor.",
    };
  if (vista.usuarioExistente?.codigo)
    return {
      resultado: {
        estado: "existente",
        nombre,
        login: vista.usuarioExistente.login,
      },
      vista,
    };
  // Lo único que falta es el celular: se le pide al conductor
  const soloFaltaCelular = vista.pideCelular && vista.impedimentos.length === 1;
  if (soloFaltaCelular && !celular)
    return { resultado: { estado: "pide_celular", nombre }, vista };
  if (
    vista.usuarioExistente ||
    (vista.impedimentos.length && !soloFaltaCelular) ||
    !vista.login
  )
    return {
      resultado: { estado: "no_disponible", mensaje: MENSAJE_NO_DISPONIBLE },
      vista,
      detalle: vista.impedimentos.join(" "),
    };

  const { resultado: r } = await crearUsuario(
    ACTOR_REGISTRO,
    documento,
    vista.login,
    soloFaltaCelular ? celular : undefined,
  );
  if (r.estado === "creado")
    return {
      resultado: { estado: "creado", nombre, login: r.login, clave: r.clave },
      vista,
    };
  if (r.estado === "existente")
    return {
      resultado: { estado: "existente", nombre, login: r.login },
      vista,
    };
  return {
    resultado: { estado: "no_disponible", mensaje: MENSAJE_NO_DISPONIBLE },
    vista,
    detalle: r.mensaje,
  };
}
