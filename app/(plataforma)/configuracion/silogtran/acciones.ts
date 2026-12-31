"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermiso } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { MODO_DEMO } from "@/lib/demo";
import { SilogtranError } from "@/lib/silogtran/cliente";
import {
  guardarCuentaServicio,
  reconectarCuentaServicio,
  usarCuentaDelEntorno,
} from "@/lib/silogtran/sesion-servicio";

/*
 * Configuración › Cuenta Silogtran. Cambiar el usuario/clave de la cuenta de
 * servicio y volver a iniciar sesión sin tocar el .env ni redesplegar.
 * La clave nunca se registra en Auditoría ni se devuelve al navegador.
 */

const MODULO = "configuracion.silogtran";
const RUTA = "/configuracion/silogtran";

export type ResultadoCuenta =
  { ok: true; mensaje: string } | { ok: false; error: string };

const esquema = z.object({
  usuario: z
    .string()
    .trim()
    .min(2, "Escribe el usuario de Silogtran.")
    .max(60)
    .regex(/^\S+$/, "El usuario no lleva espacios."),
  clave: z.string().max(100, "Clave demasiado larga."),
  reconectar: z.boolean(),
});

const mensajeDe = (e: unknown) =>
  e instanceof SilogtranError
    ? e.message
    : "No fue posible conectar con Silogtran.";

async function reconectar(actor: {
  id: string;
  email: string;
}): Promise<ResultadoCuenta> {
  try {
    await reconectarCuentaServicio(actor);
    await registrarAuditoria({
      actorId: actor.id,
      actorEmail: actor.email,
      modulo: MODULO,
      accion: "silogtran.reconectar",
    });
    return {
      ok: true,
      mensaje: "Sesión iniciada en Silogtran con la cuenta de servicio.",
    };
  } catch (e) {
    if (!(e instanceof SilogtranError)) console.error("[cuenta-silogtran]", e);
    await registrarAuditoria({
      actorId: actor.id,
      actorEmail: actor.email,
      modulo: MODULO,
      accion: "silogtran.reconectar",
      resultado: "error",
      detalle: { mensaje: mensajeDe(e) },
    });
    return { ok: false, error: mensajeDe(e) };
  } finally {
    revalidatePath(RUTA);
  }
}

export async function guardarCuenta(datos: {
  usuario: string;
  clave: string;
  reconectar: boolean;
}): Promise<ResultadoCuenta> {
  const yo = await requirePermiso(MODULO);
  const v = esquema.safeParse(datos);
  if (!v.success) return { ok: false, error: v.error.issues[0].message };
  if (MODO_DEMO)
    return { ok: true, mensaje: "Modo demostración: no se guardó nada." };

  try {
    await guardarCuentaServicio(yo, v.data.usuario, v.data.clave);
  } catch (e) {
    return { ok: false, error: mensajeDe(e) };
  }
  await registrarAuditoria({
    actorId: yo.id,
    actorEmail: yo.email,
    modulo: MODULO,
    accion: "silogtran.cuenta",
    detalle: {
      usuario: v.data.usuario,
      clave: v.data.clave ? "cambiada" : "sin cambio",
    },
  });
  revalidatePath(RUTA);
  if (!v.data.reconectar)
    return {
      ok: true,
      mensaje: "Cuenta guardada. Se usará en la próxima consulta a Silogtran.",
    };
  const r = await reconectar(yo);
  return r.ok
    ? { ok: true, mensaje: "Cuenta guardada y sesión iniciada en Silogtran." }
    : {
        ok: false,
        error: `La cuenta se guardó, pero no se pudo iniciar sesión: ${r.error}`,
      };
}

export async function reconectarAhora(): Promise<ResultadoCuenta> {
  const yo = await requirePermiso(MODULO);
  if (MODO_DEMO)
    return { ok: true, mensaje: "Modo demostración: sin conexión real." };
  return reconectar(yo);
}

export async function volverAlEntorno(): Promise<ResultadoCuenta> {
  const yo = await requirePermiso(MODULO);
  if (MODO_DEMO)
    return { ok: true, mensaje: "Modo demostración: no se cambió nada." };
  try {
    await usarCuentaDelEntorno();
  } catch (e) {
    return { ok: false, error: mensajeDe(e) };
  }
  await registrarAuditoria({
    actorId: yo.id,
    actorEmail: yo.email,
    modulo: MODULO,
    accion: "silogtran.cuenta_entorno",
  });
  revalidatePath(RUTA);
  return {
    ok: true,
    mensaje:
      "Se borró la cuenta guardada: se usará la del entorno (.env / Vercel).",
  };
}
