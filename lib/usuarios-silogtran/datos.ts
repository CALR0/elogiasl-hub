import * as cheerio from "cheerio";

/*
 * Básicos › Usuario › Crear usuario Silogtran — lógica pura (sin red), probada
 * en scripts/probar-usuarios-silogtran.ts: lectura de la ficha del tercero,
 * login propuesto, respuestas AJAX de PRADO y los campos del formulario
 * Basicos.Usuario.Home que se llenan.
 */

/** Valores fijos del usuario de un conductor (acordados con operaciones). */
export const VALORES_USUARIO = {
  /** Ciudad cuando la del conductor no se encuentra en Silogtran. */
  ciudadPorDefecto: "SANTA MARTA",
  centroCaja: "PRINCIPAL",
  /**
   * Área "TRAFICO" (value del select area_codigo). Permite que los
   * conductores vean el botón "Grabar" al hacer el checklist en Silogtran;
   * antes era "SOLO CONSULTA" (value "0") pero no permitía el grabado.
   */
  areaTrafico: "2",
  centroCosto: "PRINCIPAL",
  grupo: "CONDUCTOR",
  motivo: "Creacion usuario",
  motivoCambioClave: "Actualizacion contraseña",
  motivoCambioArea: "Actualizacion area a TRAFICO",
} as const;

export interface TerceroSilogtran {
  codigo: string;
  documento: string;
  nombre1: string;
  nombre2: string;
  apellido1: string;
  apellido2: string;
  /** Nombre completo como lo muestra Silogtran: "NOMBRE1 NOMBRE2 APELLIDO1 APELLIDO2". */
  nombre: string;
  celular: string;
  ciudad: { codigo: string; nombre: string } | null;
  esConductor: boolean;
}

const limpio = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Ficha del tercero (Maestros.Tercero.Home_111), ya decodificada en latin1. */
export function parsearTercero(html: string): TerceroSilogtran {
  const $ = cheerio.load(html);
  const valor = (n: string) =>
    limpio($(`[name="ctl0$MainModule$${n}"]`).first().attr("value"));
  const t = {
    nombre1: valor("tercero_nombre1"),
    nombre2: valor("tercero_nombre2"),
    apellido1: valor("tercero_apellido1"),
    apellido2: valor("tercero_apellido2"),
  };
  const ciudadCodigo = valor("ciudad_codigo$IDHidden");
  return {
    codigo: valor("tercero_codigo_hidden"),
    documento: valor("tercero_documento"),
    ...t,
    nombre: limpio(
      [t.nombre1, t.nombre2, t.apellido1, t.apellido2].join(" "),
    ).toUpperCase(),
    celular: valor("tercero_celular1").replace(/\D/g, ""),
    ciudad: ciudadCodigo
      ? { codigo: ciudadCodigo, nombre: valor("ciudad_codigo") }
      : null,
    esConductor: $('[name="ctl0$MainModule$CKConductor"]').is("[checked]"),
  };
}

/** El celular del usuario debe tener 10 dígitos (Silogtran lo exige). */
export const celularValido = (c: string) => /^\d{10}$/.test(c);

const soloLetras = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // tildes y la virgulilla de la Ñ
    .toLowerCase()
    .replace(/[^a-z]/g, "");

const MAX_LOGIN = 20;

/**
 * Login: primera letra del nombre + primer apellido (Juan Alberto Ramírez →
 * jramirez). Si ya existe, se prueba con la inicial del segundo apellido, con
 * la del segundo nombre y luego con un número.
 */
export function candidatosLogin(t: {
  nombre1: string;
  nombre2: string;
  apellido1: string;
  apellido2: string;
}): string[] {
  const n1 = soloLetras(t.nombre1);
  const n2 = soloLetras(t.nombre2);
  const a1 = soloLetras(t.apellido1);
  const a2 = soloLetras(t.apellido2);
  if (!n1 || !a1) return [];
  const base = `${n1[0]}${a1}`.slice(0, MAX_LOGIN);
  const lista = [
    base,
    a2 && `${base}${a2[0]}`.slice(0, MAX_LOGIN),
    n2 && `${n1[0]}${n2[0]}${a1}`.slice(0, MAX_LOGIN),
    ...[2, 3, 4, 5].map((i) => `${base.slice(0, MAX_LOGIN - 1)}${i}`),
  ].filter((x): x is string => Boolean(x));
  return [...new Set(lista)];
}

export { loginValido } from "./tipos.ts";

export { claveValida, generarClaveAleatoria } from "./tipos.ts";

/** Textos que una respuesta AJAX de PRADO pone en la página (Element.update). */
export function textosCallback(respuesta: string): string[] {
  const acciones =
    /<!--X-PRADO-ACTIONS-->([\s\S]*?)<!--\/\/X-PRADO-ACTIONS-->/.exec(
      respuesta,
    )?.[1];
  if (!acciones) return [];
  try {
    const lista = JSON.parse(acciones) as Record<string, unknown[]>[];
    return lista
      .flatMap((a) => Object.values(a))
      .map((args) => (Array.isArray(args) ? args[2] : null))
      .filter((x): x is string => typeof x === "string")
      .map(limpio)
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** ¿La validación del login (al salir del campo) dice que ya existe? */
export const loginOcupado = (respuesta: string) =>
  textosCallback(respuesta).some((t) => /ya existe/i.test(t));

/** Sugerencias de un autocompletar de PRADO (CAutoComplete): código y texto. */
export function leerSugerencias(respuesta: string, campo: string) {
  // cheerio pasa a minúsculas los nombres de atributo
  const id = `ctl0_mainmodule_${campo}`.toLowerCase();
  const $ = cheerio.load(respuesta);
  return $("li[title='false']")
    .toArray()
    .map((li) => ({
      codigo: limpio($(li).attr(`${id}_idhidden`)),
      texto: limpio($(li).attr(id)),
    }))
    .filter((s) => s.codigo);
}

/** Opciones (valor, texto) de un select del formulario. */
export function opcionesSelect(html: string, nombre: string) {
  const $ = cheerio.load(html);
  return $(`select[name="ctl0$MainModule$${nombre}"] option`)
    .toArray()
    .map((o) => ({
      valor: $(o).attr("value") ?? "",
      texto: limpio($(o).text()),
    }));
}

/**
 * Lo que deja el botón "Pasa >" de las listas dobles (CParejaListBox): en los
 * ocultos hiddenA (no asignados) y hiddenB (asignados) va
 * "valor:grupo_texto" separado por ";" (sin optgroup, el grupo es "undefined").
 */
export function pareja(
  opciones: { valor: string; texto: string }[],
  asignar: string,
): { hiddenA: string; hiddenB: string } | null {
  const elegida = opciones.find(
    (o) => o.texto.toUpperCase() === asignar.toUpperCase(),
  );
  if (!elegida) return null;
  const codificar = (o: { valor: string; texto: string }) =>
    `${o.valor}:undefined_${o.texto}`;
  return {
    hiddenA: opciones
      .filter((o) => o !== elegida)
      .map(codificar)
      .join(";"),
    hiddenB: codificar(elegida),
  };
}

export interface DatosUsuario {
  login: string;
  nombre: string;
  clave: string;
  ciudad: { codigo: string; texto: string };
  centroCaja: { codigo: string; texto: string };
  tercero: { codigo: string; texto: string };
  celular: string;
  centrosCosto: { hiddenA: string; hiddenB: string };
  grupos: { hiddenA: string; hiddenB: string };
}

/** Campos del formulario Basicos.Usuario.Home que se llenan (el resto queda como viene). */
export function camposUsuario(d: DatosUsuario): Record<string, string> {
  const m = (n: string) => `ctl0$MainModule$${n}`;
  return {
    [m("usuario_login")]: d.login,
    [m("usuario_nombre")]: d.nombre,
    [m("usuario_clave")]: d.clave,
    [m("usuario_confirma_clave")]: d.clave,
    [m("ciudad_codigo")]: d.ciudad.texto,
    [m("ciudad_codigo$IDHidden")]: d.ciudad.codigo,
    [m("cencos_codigo")]: d.centroCaja.texto,
    [m("cencos_codigo$IDHidden")]: d.centroCaja.codigo,
    [m("area_codigo")]: VALORES_USUARIO.areaTrafico,
    [m("tercero_codigo")]: d.tercero.texto,
    [m("tercero_codigo$IDHidden")]: d.tercero.codigo,
    [m("usuario_ingresocertificado")]: "NO",
    [m("usuario_restriccionhorario")]: "NO",
    [m("usuario_celular_contruproyec")]: d.celular,
    // En el formulario de un usuario existente es obligatorio; en uno nuevo
    // no aparece y PRADO lo ignora
    [m("evento_justificacion_edicion")]: VALORES_USUARIO.motivo,
    [m("centrosDeCosto_hiddenA")]: d.centrosCosto.hiddenA,
    [m("centrosDeCosto_hiddenB")]: d.centrosCosto.hiddenB,
    [m("usuarioGrupo_hiddenA")]: d.grupos.hiddenA,
    [m("usuarioGrupo_hiddenB")]: d.grupos.hiddenB,
  };
}

/** Mensajes visibles en la respuesta de "Grabar Usuario" (alertas y avisos de error). */
export function mensajesRespuesta(html: string): string[] {
  const salida = new Set<string>();
  // alert('...') y alert("..."): JavaScript tradicional
  for (const m of html.matchAll(/alert\(\s*['"]([^'"]{3,300})['"]\s*\)/g))
    salida.add(limpio(m[1]));
  // Patrones específicos que a veces vienen fuera de un alert() formal:
  // Silogtran usa mensajes como "Registro NO ha sido Guardado." o "La Nueva
  // Clave ha sido utilizada Antes" dentro de PRADO responses o inline text.
  const extras = [
    /Registro\s+NO\s+ha\s+sido\s+[Gg]uardado[.!]?/g,
    /El\s+[Rr]egistro\s+NO\s+ha\s+sido\s+guardado[!.]?/g,
    /La\s+Nueva\s+Clave\s+ha\s+sido\s+utilizada\s+Antes[.!]?/gi,
    /La\s+clave[^<"']{3,150}/gi,
    /contrase[ñn]a[^<"']{3,150}utiliz[ao]da[^<"']{0,50}/gi,
  ];
  for (const re of extras) {
    for (const m of html.matchAll(re)) {
      const t = limpio(m[0]);
      if (t.length >= 5 && t.length <= 300) salida.add(t);
    }
  }
  const $ = cheerio.load(html);
  $("script,style").remove();
  $(
    "[id*='mensaje' i], [id*='Mensaje'], [class*='mensaje' i], [id*='error' i], [class*='error' i], [id*='active_login']",
  ).each((_, el) => {
    const t = limpio($(el).text());
    if (t && t.length <= 300) salida.add(t);
  });
  return [...salida];
}

/** True si Silogtran rechazó la clave por historial ("utilizada antes"). */
export const claveReutilizada = (msgs: string[]) =>
  msgs.some((m) => /clave[^.!]*utilizada\s+antes/i.test(m));

/** Código del usuario recién grabado, si la respuesta lo trae. */
export function codigoUsuarioRespuesta(url: string, html: string) {
  const enUrl = /[?&]usuario_codigo=(\d+)/.exec(url)?.[1];
  if (enUrl) return enUrl;
  const $ = cheerio.load(html);
  return (
    limpio($('[name="ctl0$MainModule$hidden_usuario_codigo"]').attr("value")) ||
    null
  );
}

/** Campos para cambiar la clave de un usuario existente (el resto queda como viene). */
export function camposCambioClave(
  clave: string,
  /** Formulario actual del usuario: de ahí sale el valor de Estado ACTIVO. */
  formulario: string,
): Record<string, string> {
  const m = (n: string) => `ctl0$MainModule$${n}`;
  const activo = opcionesSelect(formulario, "estado_codigo").find(
    (o) => o.texto.toUpperCase() === "ACTIVO",
  );
  if (!activo)
    throw new Error(
      "No se encontró el estado ACTIVO en el formulario del usuario.",
    );
  return {
    [m("usuario_clave")]: clave,
    [m("usuario_confirma_clave")]: clave,
    [m("evento_justificacion_edicion")]: VALORES_USUARIO.motivoCambioClave,
    // Con cada cambio de clave el usuario queda ACTIVO
    [m("estado_codigo")]: activo.valor,
  };
}

/**
 * Campos para pasar el área del usuario a TRAFICO (el resto del formulario
 * queda como viene). Deja el usuario ACTIVO y pone el motivo requerido.
 * Utilidad temporal para migrar los conductores que se crearon antes con
 * "SOLO CONSULTA" (ver /basicos/usuario/crear-usuario-silogtran/area-trafico).
 */
export function camposCambioArea(
  /** Formulario actual del usuario: de ahí sale el valor de Estado ACTIVO. */
  formulario: string,
): Record<string, string> {
  const m = (n: string) => `ctl0$MainModule$${n}`;
  const activo = opcionesSelect(formulario, "estado_codigo").find(
    (o) => o.texto.toUpperCase() === "ACTIVO",
  );
  if (!activo)
    throw new Error(
      "No se encontró el estado ACTIVO en el formulario del usuario.",
    );
  return {
    [m("area_codigo")]: VALORES_USUARIO.areaTrafico,
    [m("evento_justificacion_edicion")]: VALORES_USUARIO.motivoCambioArea,
    [m("estado_codigo")]: activo.valor,
  };
}

/** Lee el value del select area_codigo tal como viene en el formulario. */
export function areaActual(html: string): string {
  const $ = cheerio.load(html);
  const sel = $('select[name="ctl0$MainModule$area_codigo"]');
  const elegida = sel.find("option[selected]").first();
  return limpio(
    (elegida.length ? elegida : sel.find("option").first()).attr("value") ?? "",
  );
}

/** Login, grupos y centros de costo asignados de un usuario (su formulario de edición). */
export function asignacionesUsuario(html: string) {
  const $ = cheerio.load(html);
  const lista = (n: string) =>
    $(`select[name="ctl0$MainModule$${n}"] option`)
      .toArray()
      .map((o) => limpio($(o).text()))
      .sort();
  return {
    login: limpio($('[name="ctl0$MainModule$usuario_login"]').attr("value")),
    // Estado seleccionado (sin "selected", el navegador toma la primera opción)
    estado: limpio(
      (() => {
        const sel = $('select[name="ctl0$MainModule$estado_codigo"]');
        const elegida = sel.find("option[selected]").first();
        return (elegida.length ? elegida : sel.find("option").first()).text();
      })(),
    ).toUpperCase(),
    grupos: lista("usuarioGrupo_listB[]"),
    centrosCosto: lista("centrosDeCosto_listB[]"),
  };
}

/**
 * Silogtran rechazó el grabado. Dos variantes del mismo mensaje conviven
 * en el portal y hay que cubrir ambas:
 *  - "El registro NO ha sido guardado!" (con el, exclamación)
 *  - "Registro NO ha sido Guardado." (sin el, mayúsculas distintas, punto)
 * Además, "La Nueva Clave ha sido utilizada Antes" implica rechazo por
 * historial aunque la variante genérica no aparezca.
 */
export const grabadoRechazado = (html: string) =>
  /\b(el\s+)?registro\s+no\s+ha\s+sido\s+guardad[oa]/i.test(html) ||
  /clave[^.!]{0,80}utilizada\s+antes/i.test(html);
