import { registrarAuditoria } from "@/lib/auditoria";
import { autorizar, cuerpoJson, json } from "@/lib/api/guardia.ts";
import { simulaCreacion } from "@/lib/anticipos/aws.ts";
import { normalizarPlanilla, type TipoBusqueda } from "@/lib/anticipos/planilla.ts";
import {
  enviarReconstruccion,
  previsualizarReconstruccion,
  type AnticipoReconstruible,
} from "@/lib/anticipos/reconstruir.ts";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";

export const runtime = "nodejs";
// Lee pantallas de Silogtran y envia N anticipos a AWS; cada uno puede
// demorar ~1 s en SAP, asi que damos 60 s de margen.
export const maxDuration = 60;

const MODULO = "financiero.transferencia.migracion-anticipo-sap";

/**
 * Reconstruccion de anticipos cuando Silogtran no genero el payload en su
 * Log de la Interfaz (incidente del 2026-12-21). Dos acciones:
 *  - `preview`: lee el consolidado/manifiesto, arma candidatos y marca cuales
 *    ya fueron reconstruidos antes. NO envia nada ni toca la BD de escritura.
 *  - `enviar`: reserva en `anticipos_reconstruidos` (idempotente via UNIQUE)
 *    y envia a AWS solo los que logro reservar. Los duplicados se devuelven
 *    como YaMigrado sin reenviar.
 */
export async function POST(req: Request) {
  const usuario = await autorizar(req, MODULO, "Migración anticipo SAP");
  if (usuario instanceof Response) return usuario;

  const cuerpo = await cuerpoJson(req);
  const accion = cuerpo?.accion;
  const tipo = cuerpo?.tipo as TipoBusqueda | undefined;
  const valor = String(cuerpo?.valor ?? "").trim();
  if (
    (tipo !== "planilla" && tipo !== "consolidado") ||
    !/^[A-Za-z0-9-]{1,30}$/.test(valor)
  )
    return json({ error: "Planilla o consolidado no válido." }, 400);

  const actor = { id: usuario.id, email: usuario.email };
  const entidadId = tipo === "planilla" ? normalizarPlanilla(valor) : valor;

  if (accion === "preview") {
    try {
      const r = await previsualizarReconstruccion(actor, tipo, valor);
      return json({ candidatos: r.candidatos, mensaje: r.mensaje });
    } catch (e) {
      const conocido = e instanceof SilogtranError;
      if (!conocido) console.error("[anticipos/reconstruir/preview]", e);
      const mensaje = conocido
        ? e.message
        : "No fue posible consultar Silogtran.";
      return json({ error: mensaje }, 502);
    }
  }

  if (accion === "enviar") {
    const candidatos = cuerpo?.candidatos as AnticipoReconstruible[] | undefined;
    if (!Array.isArray(candidatos) || !candidatos.length)
      return json({ error: "No hay anticipos seleccionados." }, 400);
    // Volvemos a filtrar los que el usuario pueda haber dejado marcados:
    // yaReconstruidos (bloqueados por UNIQUE) y enLogInterfaz (ya existen en
    // Silogtran, son el flujo de Migrar, no de Reconstruir).
    const frescos = candidatos.filter(
      (c) => !c.yaReconstruido && !c.enLogInterfaz,
    );
    if (!frescos.length)
      return json({ filas: [], simulado: simulaCreacion() });

    let filas;
    try {
      filas = await enviarReconstruccion(actor, frescos);
    } catch (e) {
      console.error("[anticipos/reconstruir/enviar]", e);
      await registrarAuditoria({
        actorId: usuario.id,
        actorEmail: usuario.email,
        modulo: MODULO,
        accion: "anticipo.reconstruir",
        entidad: tipo,
        entidadId,
        resultado: "error",
        detalle: { mensaje: (e as Error).message },
      });
      return json({ error: "Error enviando la reconstruccion." }, 502);
    }

    // Una entrada de Auditoria por anticipo reconstruido (como el flujo normal)
    for (const f of filas) {
      await registrarAuditoria({
        actorId: usuario.id,
        actorEmail: usuario.email,
        modulo: MODULO,
        accion: "anticipo.reconstruir",
        entidad: "planilla",
        entidadId: f.planilla,
        resultado:
          f.estado === "Error"
            ? "error"
            : f.estado === "YaMigrado"
              ? "denegado"
              : "ok",
        detalle: {
          reconstruido: true,
          consolidado: f.consolidado,
          transferencia: f.transferencia,
          tercero: f.nombre,
          documento: f.documento,
          estado: f.estado,
          mensaje: f.mensaje,
          http: f.httpStatus,
          ...(f.simulado && { simulado: true }),
          id: f.id,
          enviado_a_sap: f.estado === "Reconstruido" && !f.simulado,
          payload: f.payload,
        },
      });
    }
    return json({ filas, simulado: simulaCreacion() });
  }

  return json({ error: "Accion no reconocida." }, 400);
}
