/**
 * Prueba sin conexión de Básicos › Usuario › Crear usuario Silogtran: lectura
 * de la ficha del tercero, login propuesto, respuestas AJAX de PRADO y campos
 * del formulario. Usa HTML sintético con la misma forma que Silogtran (sin
 * datos reales).
 *
 * Uso: npm run test:usuarios-silogtran
 */
import assert from "node:assert/strict";
import {
  asignacionesUsuario,
  camposCambioClave,
  camposUsuario,
  candidatosLogin,
  celularValido,
  claveReutilizada,
  claveValida,
  generarClaveAleatoria,
  grabadoRechazado,
  mensajesRespuesta,
  leerSugerencias,
  loginOcupado,
  loginValido,
  opcionesSelect,
  pareja,
  parsearTercero,
} from "../lib/usuarios-silogtran/datos.ts";

const m = (n: string) => `ctl0$MainModule$${n}`;
const input = (n: string, v: string) =>
  `<input type="text" name="${m(n)}" value="${v}" />`;

// ─── Ficha del tercero ───────────────────────────────────────────────────────
const ficha = `<form>
  <input type="hidden" name="${m("tercero_codigo_hidden")}" value="7395" />
  ${input("tercero_documento", "1070000000")}
  ${input("tercero_nombre1", "JUAN")}
  ${input("tercero_nombre2", "ALBERTO")}
  ${input("tercero_apellido1", "PIÑEROS")}
  ${input("tercero_apellido2", "MEJÍA")}
  ${input("tercero_celular1", "313 554 4523")}
  ${input("ciudad_codigo", "FACATATIVA")}
  <input type="hidden" name="${m("ciudad_codigo$IDHidden")}" value="3848" />
  <input type="checkbox" name="${m("CKConductor")}" checked="checked" />
  <input type="checkbox" name="${m("CKPropietario")}" />
</form>`;
const t = parsearTercero(ficha);
assert.equal(t.codigo, "7395");
assert.equal(t.nombre, "JUAN ALBERTO PIÑEROS MEJÍA");
assert.equal(t.celular, "3135544523", "el celular queda solo con dígitos");
assert.deepEqual(t.ciudad, { codigo: "3848", nombre: "FACATATIVA" });
assert.equal(t.esConductor, true);
assert.equal(
  parsearTercero(ficha.replace('checked="checked"', "")).esConductor,
  false,
);

// ─── Login: primera letra del nombre + primer apellido, sin tildes ni Ñ ──────
const logins = candidatosLogin(t);
assert.equal(logins[0], "jpineros");
assert.equal(logins[1], "jpinerosm", "luego con la inicial del 2.º apellido");
assert.equal(logins[2], "japineros", "luego con la del 2.º nombre");
assert.ok(logins.every(loginValido));
assert.equal(
  candidatosLogin({
    nombre1: "Juan",
    nombre2: "Alberto",
    apellido1: "Ramírez",
    apellido2: "",
  })[0],
  "jramirez",
  "el ejemplo del pedido",
);
assert.equal(
  candidatosLogin({
    nombre1: "Ana",
    nombre2: "",
    apellido1: "De La Hoz",
    apellido2: "",
  })[0],
  "adelahoz",
);
assert.deepEqual(
  candidatosLogin({ nombre1: "", nombre2: "", apellido1: "X", apellido2: "" }),
  [],
);
assert.equal(loginValido("Jramirez"), false);
assert.equal(loginValido("1abc"), false);

assert.equal(celularValido("3135544523"), true);
assert.equal(celularValido("313554452"), false);
assert.equal(claveValida("Abcde1"), true);
assert.equal(claveValida("abcdef1"), false, "sin mayúscula");
assert.equal(
  claveValida("Prueba2027*"),
  false,
  "Silogtran no acepta símbolos AL CREAR",
);
assert.equal(claveValida("Prueba2027"), true);

// Generador aleatorio: siempre cumple la política del admin de Silogtran
// (misma que al crear: 6+ alfanumérica con mayús + minús + dígito)
for (let i = 0; i < 100; i++) {
  const c = generarClaveAleatoria();
  assert.equal(
    claveValida(c),
    true,
    `generarClaveAleatoria produjo "${c}" que no cumple la política`,
  );
  assert.equal(c.length, 8);
  assert.equal(
    /[^A-Za-z0-9]/.test(c),
    false,
    `generarClaveAleatoria produjo "${c}" con símbolos, Silogtran los rechaza`,
  );
}

// Captura del motivo "clave reutilizada" dentro de HTML suelto de Silogtran
const htmlRechazoClave = `
  <div id="mensaje">Registro NO ha sido Guardado.</div>
  <script>alert('La Nueva Clave ha sido utilizada Antes')</script>
`;
const msgsClave = mensajesRespuesta(htmlRechazoClave);
assert.equal(
  claveReutilizada(msgsClave),
  true,
  "detecta el mensaje de clave reutilizada",
);
const htmlRechazoGenerico = `<div id="mensaje">El registro NO ha sido guardado!</div>`;
assert.equal(
  claveReutilizada(mensajesRespuesta(htmlRechazoGenerico)),
  false,
  "no marca como reutilizada cuando no hay motivo específico",
);

// grabadoRechazado: ambas variantes del mensaje conviven en Silogtran
assert.equal(
  grabadoRechazado("El registro NO ha sido guardado!"),
  true,
  "variante con el prefijo",
);
assert.equal(
  grabadoRechazado("Registro NO ha sido Guardado."),
  true,
  "variante sin prefijo y con punto",
);
assert.equal(
  grabadoRechazado("La Nueva Clave ha sido utilizada Antes"),
  true,
  "mensaje de historial implica rechazo",
);
assert.equal(
  grabadoRechazado("Registro guardado con éxito"),
  false,
);

// ─── Respuestas AJAX de PRADO ────────────────────────────────────────────────
const accion = (texto: string) =>
  `x<!--X-PRADO-ACTIONS-->[{"Prado.Element.replace":["ctl0_MainModule_active_login","Element.update","${texto}",null]}]<!--//X-PRADO-ACTIONS-->`;
assert.equal(loginOcupado(accion("")), false);
assert.equal(
  loginOcupado(accion("Ya existe un Usuario con este  Login jpineros ")),
  true,
);
assert.equal(loginOcupado("sin acciones"), false);

const sugerencias = `<ul><li  title='true'  ></li>
<li  title='false' ctl0_MainModule_ciudad_codigo_IDHidden='10653' ctl0_MainModule_ciudad_codigo='SANTA MARTA - MAGDALENA - COLOMBIA ' ></li>
<li title='true'><table id='ctl0_MainModule_ciudad_codigo_footer'></table></li></ul>`;
assert.deepEqual(leerSugerencias(sugerencias, "ciudad_codigo"), [
  { codigo: "10653", texto: "SANTA MARTA - MAGDALENA - COLOMBIA" },
]);

// ─── Listas dobles (botón "Pasa >") ──────────────────────────────────────────
const listas = `<form><select multiple name="${m("usuarioGrupo_listA[]")}">
  <option value="3">NIIF</option><option value="6">CONDUCTOR</option><option value="4">DESPACHO</option>
</select></form>`;
const grupos = pareja(
  opcionesSelect(listas, "usuarioGrupo_listA[]"),
  "conductor",
);
assert.deepEqual(grupos, {
  hiddenA: "3:undefined_NIIF;4:undefined_DESPACHO",
  hiddenB: "6:undefined_CONDUCTOR",
});
assert.equal(pareja([], "CONDUCTOR"), null);

// ─── Campos del formulario ───────────────────────────────────────────────────
const campos = camposUsuario({
  login: "jpineros",
  nombre: t.nombre,
  clave: "Clave1",
  ciudad: { codigo: "10653", texto: "SANTA MARTA - MAGDALENA - COLOMBIA" },
  centroCaja: { codigo: "1", texto: "PRINCIPAL" },
  tercero: { codigo: "7395", texto: t.nombre },
  celular: t.celular,
  centrosCosto: {
    hiddenA: "2:undefined_CONSORCIO",
    hiddenB: "1:undefined_PRINCIPAL",
  },
  grupos: grupos!,
});
assert.equal(campos[m("usuario_clave")], campos[m("usuario_confirma_clave")]);
assert.equal(campos[m("area_codigo")], "2", "TRAFICO");
assert.equal(campos[m("usuario_ingresocertificado")], "NO");
assert.equal(campos[m("usuario_restriccionhorario")], "NO");
assert.equal(campos[m("tercero_codigo$IDHidden")], "7395");
assert.equal(campos[m("cencos_codigo$IDHidden")], "1");
assert.equal(campos[m("evento_justificacion_edicion")], "Creacion usuario");
assert.equal(campos[m("usuarioGrupo_hiddenB")], "6:undefined_CONDUCTOR");

// ─── Cambio de clave de un usuario existente ─────────────────────────────────
// Formulario de un usuario INACTIVO (como lo trae Silogtran: 22 ACTIVO, 23 INACTIVO)
const edicion = `<form>${input("usuario_login", "FPINEROS")}
  <select name="${m("estado_codigo")}"><option value="22">ACTIVO</option><option value="23" selected="selected">INACTIVO</option></select>
  <select multiple name="${m("usuarioGrupo_listB[]")}"><option value="6">CONDUCTOR</option></select>
  <select multiple name="${m("centrosDeCosto_listB[]")}"><option value="1">PRINCIPAL</option></select>
</form>`;

const cambio = camposCambioClave("Prueba2027", edicion);
assert.equal(cambio[m("usuario_clave")], "Prueba2027");
assert.equal(cambio[m("usuario_confirma_clave")], "Prueba2027");
assert.equal(
  cambio[m("evento_justificacion_edicion")],
  "Actualizacion contraseña",
);
assert.equal(cambio[m("estado_codigo")], "22", "siempre queda ACTIVO");
assert.equal(
  Object.keys(cambio).length,
  4,
  "solo clave, repetir, motivo y estado: el resto queda como viene",
);
assert.throws(
  () => camposCambioClave("Prueba2027", "<form></form>"),
  /ACTIVO/,
  "sin la opción ACTIVO no se graba",
);

assert.deepEqual(asignacionesUsuario(edicion), {
  login: "FPINEROS",
  estado: "INACTIVO",
  grupos: ["CONDUCTOR"],
  centrosCosto: ["PRINCIPAL"],
});
assert.equal(
  asignacionesUsuario(edicion.replace(' selected="selected"', "")).estado,
  "ACTIVO",
  "sin selected, el navegador toma la primera opción",
);
assert.equal(grabadoRechazado("<b>El registro NO ha sido guardado!</b>"), true);
assert.equal(grabadoRechazado("<b>Registro modificado</b>"), false);

console.log("\nTodo en orden.");
