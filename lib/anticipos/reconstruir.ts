import "server-only";
import { randomUUID } from "node:crypto";
import * as cheerio from "cheerio";
import type { Silogtran } from "@/lib/silogtran/cliente.ts";
import { conSilogtran, type Actor } from "@/lib/silogtran/sesion-servicio.ts";
import { simulaCreacion } from "./aws.ts";
import { parsearPayloads } from "./parser.ts";
import { normalizarPlanilla, type TipoBusqueda } from "./planilla.ts";
import { createAdminClient } from "@/lib/supabase/admin.ts";

/*
 * Reconstruccion de anticipos cuando el Log de la Interfaz de Silogtran vino
 * vacio (la interfaz que genera el JSON nunca corrio, por una intermitencia).
 * De la pantalla del consolidado (Financiero.Transferencia.Home_111 → fila
 * ItemsTercero) salen Xblnr, valor, Zplanilla, fecha y el beneficiario de la
 * transferencia. Pero el Lifnr de SAP NO es el beneficiario: es el POSEEDOR
 * del manifiesto (se consulta en Despacho.Manifiesto_003.Home_111 →
 * tercero_codigo_poseedor → ficha del tercero → tercero_documento). Esto se
 * descubrio con el caso 0101231848 (SAP rechazo con "El acreedor ... no
 * existe" porque le mandamos la cedula del conductor en vez del poseedor).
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
  /** Documento del POSEEDOR del manifiesto (va a Lifnr; SAP lo requiere asi). */
  documento: string;
  /** Nombre del POSEEDOR del manifiesto (para que el usuario verifique). */
  nombre: string;
  /**
   * Beneficiario de la transferencia (quien recibio el pago en el banco).
   * Puede ser distinto del poseedor (conductor, propietario externo…); se
   * muestra solo como contexto, NO va al payload de SAP.
   */
  beneficiario: { documento: string; nombre: string } | null;
  /** Tipo de comprobante: "ANTICIPO", "SEGUNDO ANTICIPO", etc. */
  tipoComprobante: string;
  /** Fecha + hora que va a Budat (ISO sin zona). */
  budat: string;
  /** True si ya se habia reconstruido antes (unique key hit). */
  yaReconstruido: boolean;
  /** True si el Log de la Interfaz ahora si lo tiene (Silogtran se recupero). */
  enLogInterfaz: boolean;
  /**
   * True si existe una reconstruccion previa (con la logica vieja, Lifnr =
   * beneficiario) que SAP posiblemente rechazo. Ahora se puede reenviar con
   * el poseedor correcto. Solo informativo.
   */
  reintentoDeLifnrErrado?: {
    lifnrAnterior: string;
    estadoAnterior: string;
    creadoEn: string;
  };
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
 * Lee el manifiesto. Devuelve los consolidados asociados (uno por cada
 * transferencia visible), la hora exacta del Budat y el codigo del poseedor
 * (quien va como Lifnr al payload de SAP).
 */
function parsearManifiesto(html: string): {
  consolidados: string[];
  horaGeneracion: string | null;
  codigoPoseedor: string | null;
  nombrePoseedor: string | null;
} {
  const $ = cheerio.load(html);
  const consolidados = new Set<string>();
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href") ?? "";
    const m = href.match(/[?&]contra_codigo=(\d+)/);
    if (m) consolidados.add(m[1]);
  });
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
  const codigoPoseedor =
    $('[name="ctl0$MainModule$tercero_codigo_poseedor"]')
      .attr("value")
      ?.trim() || null;
  const nombrePoseedor =
    $('[name="ctl0$MainModule$poseedor_nombre"]').attr("value")?.trim() ||
    $('[name="ctl0$MainModule$propietario_nombre"]').attr("value")?.trim() ||
    null;
  return {
    consolidados: [...consolidados],
    horaGeneracion,
    codigoPoseedor,
    nombrePoseedor,
  };
}

/** Documento y nombre de un tercero a partir de su ficha (Maestros.Tercero.Home_111). */
function parsearFichaTercero(html: string): {
  documento: string;
  nombre: string;
} {
  const $ = cheerio.load(html);
  const v = (n: string) =>
    ($(`[name="ctl0$MainModule$${n}"]`).attr("value") || "").trim();
  const documento = v("tercero_documento");
  const nombre = [
    v("tercero_nombre1"),
    v("tercero_nombre2"),
    v("tercero_apellido1"),
    v("tercero_apellido2"),
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return { documento, nombre };
}

interface Poseedor {
  codigo: string;
  documento: string;
  nombre: string;
}

/**
 * Resuelve el poseedor del manifiesto (quien va como Lifnr a SAP). Usa cache
 * para que un mismo manifiesto no se lea mas de una vez. Devuelve null solo
 * si el manifiesto no tiene poseedor (raro) o si falla la ficha del tercero.
 */
async function obtenerPoseedor(
  cli: Silogtran,
  manifiesto: string,
  cache: Map<string, Poseedor | null>,
): Promise<Poseedor | null> {
  if (cache.has(manifiesto)) return cache.get(manifiesto) ?? null;
  try {
    const html = await cli.paginaManifiesto(manifiesto);
    const m = parsearManifiesto(html);
    if (!m.codigoPoseedor || !/^\d+$/.test(m.codigoPoseedor)) {
      cache.set(manifiesto, null);
      return null;
    }
    const ficha = await cli.detalleTercero(m.codigoPoseedor);
    const t = parsearFichaTercero(ficha);
    if (!t.documento) {
      cache.set(manifiesto, null);
      return null;
    }
    const info: Poseedor = {
      codigo: m.codigoPoseedor,
      documento: t.documento,
      nombre: t.nombre || m.nombrePoseedor || "",
    };
    cache.set(manifiesto, info);
    return info;
  } catch {
    cache.set(manifiesto, null);
    return null;
  }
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
  // Todo el flujo bajo un solo conSilogtran: comparte sesion y cache entre
  // consolidado(s), manifiesto(s) y fichas de poseedores.
  const { candidatos, mensaje } = await conSilogtran(actor, async (cli) => {
    // 1. Log de la Interfaz: marca por transferencia, no por planilla entera.
    const htmlLog = await cli.buscarLogInterfaz(tipo, valor);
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

    const brutos: Array<{
      fila: FilaConsolidado;
      consolidado: string;
      budatFecha: string | null;
      budatHora: string | null;
    }> = [];

    const poseedorCache = new Map<string, Poseedor | null>();
    const planilla = tipo === "planilla" ? normalizarPlanilla(valor) : null;

    if (tipo === "consolidado") {
      const html = await cli.paginaConsolidado(valor);
      const cons = parsearConsolidado(html);
      for (const f of cons.filas)
        brutos.push({
          fila: f,
          consolidado: valor,
          budatFecha: cons.fechaDispersion,
          budatHora: cons.horaGeneracion,
        });
    } else if (planilla) {
      // Leo el manifiesto UNA vez: me da los consolidados y precargo el
      // poseedor (que vale para todas las filas que apunten a esta planilla).
      const htmlMan = await cli.paginaManifiesto(planilla);
      const info = parsearManifiesto(htmlMan);
      if (!info.consolidados.length)
        return {
          candidatos: [],
          mensaje:
            "El manifiesto no tiene transferencias asociadas en Silogtran. Nada que reconstruir.",
        };
      // Resuelvo el poseedor de este manifiesto y lo cacheo
      if (info.codigoPoseedor && /^\d+$/.test(info.codigoPoseedor)) {
        try {
          const ficha = await cli.detalleTercero(info.codigoPoseedor);
          const t = parsearFichaTercero(ficha);
          if (t.documento)
            poseedorCache.set(planilla, {
              codigo: info.codigoPoseedor,
              documento: t.documento,
              nombre: t.nombre || info.nombrePoseedor || "",
            });
        } catch {
          // Si falla la ficha del tercero, dejamos el cache sin entrada y
          // obtenerPoseedor lo intentara de nuevo mas abajo.
        }
      }
      for (const cc of info.consolidados) {
        const html = await cli.paginaConsolidado(cc);
        const cons = parsearConsolidado(html);
        for (const f of cons.filas) {
          if (normalizarPlanilla(f.planilla) !== planilla) continue;
          brutos.push({
            fila: f,
            consolidado: cc,
            budatFecha: cons.fechaDispersion,
            budatHora: info.horaGeneracion,
          });
        }
      }
    }

    // 2. Para cada fila, resolver el poseedor de SU manifiesto (necesario
    // sobre todo en busqueda por consolidado, que agrupa varios manifiestos).
    const candidatos: AnticipoReconstruible[] = [];
    for (const b of brutos) {
      const planillaFila = normalizarPlanilla(b.fila.planilla);
      const poseedor = await obtenerPoseedor(cli, planillaFila, poseedorCache);
      candidatos.push(
        armarCandidato(b.fila, b.consolidado, b.budatFecha, b.budatHora, poseedor),
      );
    }

    // 3. Marca los que ya estan en el Log (van por la pestana Migrar).
    for (const c of candidatos) {
      const k = `${c.planilla}|${c.comprobanteEgreso}|${c.documento}`;
      if (clavesEnLog.has(k)) c.enLogInterfaz = true;
    }
    return { candidatos };
  });
  if (mensaje) return { candidatos, mensaje };

  await marcarYaReconstruidos(candidatos);
  return { candidatos };
}

function armarCandidato(
  f: FilaConsolidado,
  consolidado: string,
  budatFecha: string | null,
  budatHora: string | null,
  poseedor: Poseedor | null,
): AnticipoReconstruible {
  // Lifnr = documento del POSEEDOR (SAP lo exige asi). El beneficiario de la
  // transferencia (f.tercero*) va solo como contexto para que el usuario lo
  // verifique en el preview.
  const beneficiario =
    f.tercero_documento && f.tercero
      ? { documento: f.tercero_documento, nombre: f.tercero }
      : null;
  return {
    transferencia: f.transferencia,
    consolidado,
    planilla: normalizarPlanilla(f.planilla),
    comprobanteEgreso: f.comprobanteEgreso,
    valorTexto: f.valor,
    wrbtr: normalizarValor(f.valor),
    // Si no se pudo resolver el poseedor, cae al beneficiario (comportamiento
    // anterior) con un aviso en el nombre para que el usuario lo vea.
    documento: poseedor?.documento || f.tercero_documento,
    nombre: poseedor
      ? poseedor.nombre
      : `${f.tercero} (no se pudo resolver el poseedor; revisa el manifiesto)`,
    beneficiario:
      poseedor &&
      beneficiario &&
      beneficiario.documento !== poseedor.documento
        ? beneficiario
        : null,
    tipoComprobante: f.tipoComprobante,
    budat: armarBudat(budatFecha, budatHora),
    yaReconstruido: false,
    enLogInterfaz: false,
  };
}

/**
 * Marca el estado de cada candidato contra `anticipos_reconstruidos`:
 * - yaReconstruido: existe fila con la misma triple (planilla, xblnr, lifnr).
 * - reintentoDeLifnrErrado: existe fila para (planilla, xblnr) pero con
 *   LIFNR DISTINTO al poseedor nuevo. Esto pasa con las reconstrucciones
 *   viejas (antes del 2026-12-29) que mandaban el documento del beneficiario
 *   de la transferencia en vez del poseedor del manifiesto. Esas casi seguro
 *   fallaron en SAP ("acreedor no existe"). Ahora se pueden reenviar con el
 *   Lifnr correcto y la UNIQUE no choca (triple nueva).
 */
async function marcarYaReconstruidos(candidatos: AnticipoReconstruible[]) {
  if (!candidatos.length) return;
  const admin = createAdminClient();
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
    // Match exacto por la triple
    const exacto = previos.find(
      (x) =>
        x.planilla === c.planilla &&
        x.xblnr === c.comprobanteEgreso &&
        x.lifnr === c.documento,
    );
    if (exacto) {
      c.yaReconstruido = true;
      c.reconstruidoPrevio = {
        id: exacto.id,
        estado: exacto.estado,
        creadoPor: exacto.creado_por_email,
        creadoEn: exacto.creado_en,
      };
      continue;
    }
    // Match parcial: misma (planilla, xblnr) pero con lifnr distinto. Casi
    // seguro es la version vieja que usaba el beneficiario como Lifnr.
    const parcial = previos
      .filter(
        (x) => x.planilla === c.planilla && x.xblnr === c.comprobanteEgreso,
      )
      .sort((a, b) => a.creado_en.localeCompare(b.creado_en))[0];
    if (parcial) {
      c.reintentoDeLifnrErrado = {
        lifnrAnterior: parcial.lifnr,
        estadoAnterior: parcial.estado,
        creadoEn: parcial.creado_en,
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
