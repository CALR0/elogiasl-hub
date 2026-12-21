import "server-only";
import { randomUUID } from "node:crypto";
import * as cheerio from "cheerio";
import { conSilogtran, type Actor } from "@/lib/silogtran/sesion-servicio.ts";
import { simulaCreacion } from "./aws.ts";
import { parsearPayloads } from "./parser.ts";
import { normalizarPlanilla, type TipoBusqueda } from "./planilla.ts";
import { createAdminClient } from "@/lib/supabase/admin.ts";

/*
 * Reconstruccion de anticipos cuando el Log de la Interfaz de Silogtran vino
 * vacio (la interfaz que genera el JSON nunca corrio, por una intermitencia).
 * Los campos reales del payload se sacan de la pantalla del consolidado
 * (Financiero.Transferencia.Home_111 → fila ItemsTercero con tercero_documento,
 * ComegrCodigo, valor, reptra_numerodocumento y tipocomprobante). Validado
 * contra 12 payloads reales de Silogtran (2026-12-21).
 */

// Constantes del payload AnticipoContabSet.create (verificadas en 12 payloads
// reales: nunca cambian). Si algun dia Elogia maneja otra sociedad SAP u otra
// cuenta contable, hay que parametrizar estos valores.
const CONSTANTES = {
  idInternal: "901056917",
  source: "dml",
  specversion: "1.0",
  datacontenttype: "application/json",
  time: "2018-04-05T17:31:00Z",
  bukrs: "DA25",
  hkont: "1110102005",
} as const;

const AWS_API_BASE =
  process.env.AWS_API_BASE ||
  "https://uss5a626ei.execute-api.sa-east-1.amazonaws.com/prod";
const X_API_KEY = process.env.X_API_KEY || "";

export interface AnticipoReconstruible {
  /** Numero de la transferencia individual (fila del consolidado). */
  transferencia: string;
  /** Codigo del consolidado al que pertenece la transferencia. */
  consolidado: string;
  /** Planilla / manifiesto (va a Zplanilla). */
  planilla: string;
  /** Comprobante egreso (va a Xblnr). */
  comprobanteEgreso: string;
  /** Monto crudo tal como Silogtran lo expone, p. ej. "374,000.00". */
  valorTexto: string;
  /** Monto normalizado para SAP, p. ej. "374000". */
  wrbtr: string;
  /** Documento del beneficiario (va a Lifnr). */
  documento: string;
  /** Nombre del beneficiario (para que el usuario verifique). */
  nombre: string;
  /** Tipo de comprobante: "ANTICIPO", "SEGUNDO ANTICIPO", etc. */
  tipoComprobante: string;
  /** Fecha + hora que va a Budat (ISO sin zona). */
  budat: string;
  /** True si ya se habia reconstruido antes (unique key hit). */
  yaReconstruido: boolean;
  /** True si el Log de la Interfaz ahora si lo tiene (Silogtran se recupero). */
  enLogInterfaz: boolean;
  /** Estado previo si yaReconstruido (del registro en la tabla). */
  reconstruidoPrevio?: {
    id: string;
    estado: string;
    creadoPor: string | null;
    creadoEn: string;
  };
}

interface FilaConsolidado {
  transferencia: string;
  tercero: string;
  tercero_documento: string;
  valor: string;
  comprobanteEgreso: string;
  tipoComprobante: string;
  tipoTransferencia: string;
  planilla: string;
  fechaDispersion: string | null;
}

/**
 * Extrae todas las filas ItemsTercero de la pantalla del consolidado. Cada
 * fila trae en sus inputs ocultos todo lo necesario para reconstruir el
 * payload de SAP sin abrir la ficha del tercero.
 */
export function parsearConsolidado(html: string): {
  codigo: string;
  fechaDispersion: string | null;
  horaGeneracion: string | null;
  filas: FilaConsolidado[];
} {
  const $ = cheerio.load(html);
  const codigo = $('[name$="$codigo_hidden"], [name$="$contra_codigo"]')
    .first()
    .attr("value")
    ?.trim();
  const fechaDispersion =
    $('[name$="$fecha_dispersion"]').attr("value")?.trim() || null;
  // Hora de "GENERACION DEL CONSOLIDADO DE TRANSFERENCIA" en la tabla Eventos
  let horaGeneracion: string | null = null;
  $("table tr").each((_, tr) => {
    const celdas = $(tr)
      .find("td")
      .toArray()
      .map((c) => $(c).text().trim());
    if (
      celdas[1]?.includes("GENERACION DEL CONSOLIDADO") &&
      /^\d{2}:\d{2}:\d{2}$/.test(celdas[3] ?? "")
    )
      horaGeneracion = celdas[3];
  });

  const filas: FilaConsolidado[] = [];
  const porPrefijo = new Map<string, Record<string, string>>();
  $('input[name*="$MainModule$ItemsTercero$"]').each((_, el) => {
    const name = $(el).attr("name") || "";
    const value = $(el).attr("value");
    if (!value) return;
    // name = ctl0$MainModule$ItemsTercero$ctlN$campo
    const partes = name.split("$");
    if (partes.length < 5) return;
    const prefijo = partes.slice(0, 4).join("$");
    const campo = partes.slice(4).join("$");
    const existente = porPrefijo.get(prefijo) ?? {};
    existente[campo] = value;
    porPrefijo.set(prefijo, existente);
  });
  for (const campos of porPrefijo.values()) {
    const transferencia = campos.transferencia || campos.codigo;
    if (!transferencia) continue;
    filas.push({
      transferencia,
      tercero: campos.tercero ?? "",
      tercero_documento: campos.tercero_documento ?? "",
      valor: campos.valor ?? "",
      comprobanteEgreso: campos.ComegrCodigo ?? "",
      tipoComprobante: campos.tipocomprobante ?? "",
      tipoTransferencia: campos.TipoTransferencia ?? "",
      planilla: campos.reptra_numerodocumento ?? "",
      fechaDispersion,
    });
  }
  return { codigo: codigo ?? "", fechaDispersion, horaGeneracion, filas };
}

/** "374,000.00" → "374000". Silogtran usa coma como miles y `.` como decimal. */
export function normalizarValor(texto: string): string {
  const s = texto.replace(/,/g, "").trim();
  const n = Number.parseFloat(s);
  if (!Number.isFinite(n)) return "0";
  return String(Math.round(n));
}

/** "2026-12-21" + "10:45:52" → "2026-12-21T10:45:52". */
function armarBudat(fecha: string | null, hora: string | null): string {
  const f = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : hoyISO();
  const h = hora && /^\d{2}:\d{2}:\d{2}$/.test(hora) ? hora : "00:00:00";
  return `${f}T${h}`;
}

function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Lee el manifiesto en Silogtran y devuelve los codigos de consolidado
 * asociados (uno por cada transferencia visible). Robusto: no depende de los
 * eventos (que pueden faltar si la migracion fallo).
 */
async function consolidadosDelManifiesto(
  actor: Actor,
  manifiesto: string,
): Promise<{ consolidados: string[]; horaGeneracion: string | null }> {
  const html = await conSilogtran(actor, (cli) =>
    cli.paginaManifiesto(manifiesto),
  );
  const $ = cheerio.load(html);
  const consolidados = new Set<string>();
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href") ?? "";
    const m = href.match(/[?&]contra_codigo=(\d+)/);
    if (m) consolidados.add(m[1]);
  });
  // Hora de "GENERACION DEL MANIFIESTO" (es el Budat exacto segun validacion)
  let horaGeneracion: string | null = null;
  $("table tr").each((_, tr) => {
    const celdas = $(tr)
      .find("td")
      .toArray()
      .map((c) => $(c).text().trim());
    if (
      celdas[1]?.includes("GENERACION DEL MANIFIESTO") &&
      /^\d{2}:\d{2}:\d{2}$/.test(celdas[3] ?? "")
    )
      horaGeneracion = celdas[3];
  });
  return { consolidados: [...consolidados], horaGeneracion };
}

/**
 * Detecta candidatos a reconstruccion (sin reservar ni enviar). Marca cuales
 * ya fueron reconstruidos antes y cuales acaban de aparecer en el Log de la
 * Interfaz (Silogtran se recupero). Lo que se muestra en la pantalla de
 * confirmacion antes de enviar nada.
 */
export async function previsualizarReconstruccion(
  actor: Actor,
  tipo: TipoBusqueda,
  valor: string,
): Promise<{
  candidatos: AnticipoReconstruible[];
  mensaje?: string;
}> {
  // Consulto el Log de la Interfaz: cada AnticipoContabSet.create tiene su
  // propio (Zplanilla, Xblnr, Lifnr). Lo uso para marcar por transferencia,
  // NO para cortar la planilla entera: un manifiesto puede tener un anticipo
  // ya migrado y un sobreanticipo que nunca llego al Log.
  const htmlLog = await conSilogtran(actor, (cli) =>
    cli.buscarLogInterfaz(tipo, valor),
  );
  const payloadsEnLog = parsearPayloads(htmlLog, tipo, valor);
  const clavesEnLog = new Set<string>();
  for (const p of payloadsEnLog) {
    const d = (p.payload.data ?? {}) as {
      Zplanilla?: string;
      Xblnr?: string;
      Lifnr?: string;
    };
    if (d.Zplanilla && d.Xblnr && d.Lifnr)
      clavesEnLog.add(
        `${normalizarPlanilla(d.Zplanilla)}|${d.Xblnr}|${d.Lifnr}`,
      );
  }

  const candidatos: AnticipoReconstruible[] = [];
  const planilla = tipo === "planilla" ? normalizarPlanilla(valor) : null;

  if (tipo === "consolidado") {
    const html = await conSilogtran(actor, (cli) =>
      cli.paginaConsolidado(valor),
    );
    const cons = parsearConsolidado(html);
    for (const f of cons.filas)
      candidatos.push(
        armarCandidato(f, valor, armarBudat(cons.fechaDispersion, cons.horaGeneracion)),
      );
  } else if (planilla) {
    const { consolidados, horaGeneracion } = await consolidadosDelManifiesto(
      actor,
      planilla,
    );
    if (!consolidados.length)
      return {
        candidatos: [],
        mensaje:
          "El manifiesto no tiene transferencias asociadas en Silogtran. Nada que reconstruir.",
      };
    for (const cc of consolidados) {
      const html = await conSilogtran(actor, (cli) =>
        cli.paginaConsolidado(cc),
      );
      const cons = parsearConsolidado(html);
      for (const f of cons.filas) {
        if (normalizarPlanilla(f.planilla) !== planilla) continue;
        candidatos.push(
          armarCandidato(f, cc, armarBudat(cons.fechaDispersion, horaGeneracion)),
        );
      }
    }
  }

  // Marco los que ya estan en el Log: estos NO se reconstruyen (usar Migrar).
  for (const c of candidatos) {
    const k = `${c.planilla}|${c.comprobanteEgreso}|${c.documento}`;
    if (clavesEnLog.has(k)) c.enLogInterfaz = true;
  }
  await marcarYaReconstruidos(candidatos);
  return { candidatos };
}

function armarCandidato(
  f: FilaConsolidado,
  consolidado: string,
  budat: string,
): AnticipoReconstruible {
  return {
    transferencia: f.transferencia,
    consolidado,
    planilla: normalizarPlanilla(f.planilla),
    comprobanteEgreso: f.comprobanteEgreso,
    valorTexto: f.valor,
    wrbtr: normalizarValor(f.valor),
    documento: f.tercero_documento,
    nombre: f.tercero,
    tipoComprobante: f.tipoComprobante,
    budat,
    yaReconstruido: false,
    enLogInterfaz: false,
  };
}

/** Para cada candidato marca si ya existe una fila en `anticipos_reconstruidos`. */
async function marcarYaReconstruidos(candidatos: AnticipoReconstruible[]) {
  if (!candidatos.length) return;
  const admin = createAdminClient();
  // Filtro por planilla ∪ xblnr ∪ lifnr. Como la triple no esta indexada,
  // consultamos por planilla (que si tiene indice) y filtramos en memoria.
  const planillas = [...new Set(candidatos.map((c) => c.planilla))];
  const { data } = await admin
    .from("anticipos_reconstruidos")
    .select("id, planilla, xblnr, lifnr, estado, creado_por_email, creado_en")
    .in("planilla", planillas);
  const previos = (data ?? []) as Array<{
    id: string;
    planilla: string;
    xblnr: string;
    lifnr: string;
    estado: string;
    creado_por_email: string | null;
    creado_en: string;
  }>;
  for (const c of candidatos) {
    const p = previos.find(
      (x) =>
        x.planilla === c.planilla &&
        x.xblnr === c.comprobanteEgreso &&
        x.lifnr === c.documento,
    );
    if (p) {
      c.yaReconstruido = true;
      c.reconstruidoPrevio = {
        id: p.id,
        estado: p.estado,
        creadoPor: p.creado_por_email,
        creadoEn: p.creado_en,
      };
    }
  }
}

export function armarPayload(c: AnticipoReconstruible, id: string) {
  return {
    id,
    id_internal: CONSTANTES.idInternal,
    source: CONSTANTES.source,
    specversion: CONSTANTES.specversion,
    datacontenttype: CONSTANTES.datacontenttype,
    time: CONSTANTES.time,
    type: "AnticipoContabSet.create",
    data: {
      Budat: c.budat,
      Bukrs: CONSTANTES.bukrs,
      Hkont: CONSTANTES.hkont,
      Lifnr: c.documento,
      Wrbtr: c.wrbtr,
      Xblnr: c.comprobanteEgreso,
      Zplanilla: c.planilla,
    },
  };
}

export interface FilaReconstruccion {
  transferencia: string;
  consolidado: string;
  planilla: string;
  comprobanteEgreso: string;
  documento: string;
  nombre: string;
  wrbtr: string;
  estado: "Reconstruido" | "Duplicado" | "Error" | "YaMigrado";
  httpStatus: number | null;
  mensaje: string;
  simulado: boolean;
  payload: unknown;
  id: string | null;
}

/** Envia a AWS. Reutiliza la logica de aws.ts para que no divirjan. */
async function crearEnAws(payload: unknown) {
  if (simulaCreacion())
    return { httpStatus: 201, simulado: true, body: null as unknown };
  const resp = await fetch(`${AWS_API_BASE}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": X_API_KEY },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
  const texto = await resp.text().catch(() => "");
  let body: unknown = texto;
  try {
    body = JSON.parse(texto);
  } catch {
    // Respuesta no JSON: se deja el texto
  }
  return { httpStatus: resp.status, simulado: false, body };
}

/**
 * Reserva las filas en la tabla (idempotente), envia a AWS las nuevas y
 * actualiza el estado. Las que ya estaban se devuelven como YaMigrado SIN
 * reenviar a AWS. Idempotente contra carreras entre coordinadores.
 */
export async function enviarReconstruccion(
  actor: Actor,
  candidatos: AnticipoReconstruible[],
): Promise<FilaReconstruccion[]> {
  const admin = createAdminClient();
  const resultados: FilaReconstruccion[] = [];
  const creadoPor =
    actor.id && /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null;

  for (const c of candidatos) {
    const id = randomUUID();
    const payload = armarPayload(c, id);

    let nuevoId: string | null = null;
    try {
      const { data, error } = await admin.rpc(
        "anticipos_reconstruidos_reservar",
        {
          p_id: id,
          p_planilla: c.planilla,
          p_xblnr: c.comprobanteEgreso,
          p_lifnr: c.documento,
          p_wrbtr: c.wrbtr,
          p_budat: c.budat,
          p_payload: payload,
          p_consolidado: c.consolidado,
          p_tercero: c.nombre,
          p_creado_por: creadoPor,
          p_creado_por_email: actor.email ?? null,
        },
      );
      if (error) throw error;
      nuevoId = (data as string | null) ?? null;
    } catch (e) {
      resultados.push({
        transferencia: c.transferencia,
        consolidado: c.consolidado,
        planilla: c.planilla,
        comprobanteEgreso: c.comprobanteEgreso,
        documento: c.documento,
        nombre: c.nombre,
        wrbtr: c.wrbtr,
        estado: "Error",
        httpStatus: null,
        mensaje: `No se pudo reservar la reconstruccion: ${(e as Error).message}`,
        simulado: false,
        payload,
        id: null,
      });
      continue;
    }

    if (!nuevoId) {
      // Ya existia: el hub nunca lo reenvia (idempotencia).
      resultados.push({
        transferencia: c.transferencia,
        consolidado: c.consolidado,
        planilla: c.planilla,
        comprobanteEgreso: c.comprobanteEgreso,
        documento: c.documento,
        nombre: c.nombre,
        wrbtr: c.wrbtr,
        estado: "YaMigrado",
        httpStatus: null,
        mensaje:
          "Ya se habia reconstruido antes desde el HUB para esta planilla y este tercero. No se reenvia.",
        simulado: false,
        payload,
        id: null,
      });
      continue;
    }

    // Reservado: envio a AWS y actualizo el estado
    try {
      const aws = await crearEnAws(payload);
      const estado: "enviado" | "simulado" | "error" =
        aws.httpStatus === 201
          ? aws.simulado
            ? "simulado"
            : "enviado"
          : "error";
      await admin.rpc("anticipos_reconstruidos_cerrar", {
        p_id: id,
        p_estado: estado,
        p_http_status: aws.httpStatus ?? null,
        p_respuesta: aws.body ?? null,
      });
      resultados.push({
        transferencia: c.transferencia,
        consolidado: c.consolidado,
        planilla: c.planilla,
        comprobanteEgreso: c.comprobanteEgreso,
        documento: c.documento,
        nombre: c.nombre,
        wrbtr: c.wrbtr,
        estado: estado === "error" ? "Error" : "Reconstruido",
        httpStatus: aws.httpStatus ?? null,
        mensaje:
          estado === "simulado"
            ? "Reconstruccion simulada (sin X_API_KEY)."
            : estado === "enviado"
              ? `Reconstruido y enviado a SAP con id ${id}.`
              : `AWS devolvio HTTP ${aws.httpStatus}: ${bodyMensaje(aws.body)}`,
        simulado: aws.simulado,
        payload,
        id,
      });
    } catch (e) {
      // Error de red (AWS no respondio): libero la reserva para que se pueda
      // reintentar luego. Solo mantengo la reserva cuando AWS si contesto,
      // aunque sea con error: el mismo payload no va a prosperar en un retry.
      await admin
        .from("anticipos_reconstruidos")
        .delete()
        .eq("id", id);
      resultados.push({
        transferencia: c.transferencia,
        consolidado: c.consolidado,
        planilla: c.planilla,
        comprobanteEgreso: c.comprobanteEgreso,
        documento: c.documento,
        nombre: c.nombre,
        wrbtr: c.wrbtr,
        estado: "Error",
        httpStatus: null,
        mensaje: `Error enviando a AWS: ${(e as Error).message}`,
        simulado: false,
        payload,
        id,
      });
    }
  }
  return resultados;
}

function bodyMensaje(body: unknown): string {
  if (!body) return "(sin respuesta)";
  if (typeof body === "string") return body.slice(0, 300);
  if (typeof body === "object" && body && "message" in body)
    return String((body as { message: unknown }).message ?? "").slice(0, 300);
  try {
    return JSON.stringify(body).slice(0, 300);
  } catch {
    return "(respuesta no serializable)";
  }
}
