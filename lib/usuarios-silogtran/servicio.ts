import "server-only";
import { MODO_DEMO } from "@/lib/demo";
import type { Silogtran } from "@/lib/silogtran/cliente.ts";
import { conSilogtran, type Actor } from "@/lib/silogtran/sesion-servicio.ts";
import {
  VALORES_USUARIO,
  asignacionesUsuario,
  camposCambioClave,
  camposUsuario,
  grabadoRechazado,
  candidatosLogin,
  celularValido,
  claveValida,
  codigoUsuarioRespuesta,
  leerSugerencias,
  loginOcupado,
  mensajesRespuesta,
  opcionesSelect,
  pareja,
  parsearTercero,
  type DatosUsuario,
} from "./datos.ts";
import type {
  ResultadoCambioClave,
  ResultadoCreacion,
  VistaConductor,
} from "./tipos.ts";

/*
 * Básicos › Usuario › Crear usuario Silogtran. Con la cuenta de servicio:
 * 1. Maestros.Tercero.Buscar por documento → ficha del tercero (conductor).
 * 2. Basicos.Usuario.Buscar por tercero → ¿ya tiene usuario?
 * 3. Formulario Basicos.Usuario.Home: validación de logins y autocompletar
 *    (ciudad, centro de caja), solo consultas.
 * 4. Solo al crear: "Grabar Usuario" y confirmación buscando el login.
 */

export const normalizarDocumento = (s: unknown) =>
  String(s ?? "").replace(/\D/g, "");

interface Preparado {
  vista: VistaConductor;
  datos: Omit<DatosUsuario, "login" | "clave"> | null;
}

async function preparar(
  cli: Silogtran,
  documento: string,
  logins?: string[],
  /** Celular escrito a mano, solo si el Celular1 de Silogtran no sirve. */
  celularDigitado?: string,
): Promise<Preparado> {
  const ficha = await cli.fichaTerceroPorDocumento(documento);
  const t = parsearTercero(ficha.html);
  const terceroCodigo = t.codigo || ficha.codigo;
  const existente = await cli.buscarUsuario({ terceroCodigo });

  // Ya tiene usuario (Basicos.Usuario.Buscar por tercero): no hay nada que
  // armar ni logins que proponer
  if (existente)
    return {
      vista: {
        documento,
        terceroCodigo,
        nombre: t.nombre,
        esConductor: t.esConductor,
        celular: t.celular,
        celularValido: celularValido(t.celular),
        pideCelular: false,
        ciudad: null,
        // Código vacío = varios usuarios para el mismo tercero
        usuarioExistente: { codigo: existente.codigo, login: existente.login },
        login: null,
        loginsOcupados: [],
        impedimentos: [
          existente.codigo
            ? `El conductor ya tiene el usuario ${existente.login || existente.codigo} en Silogtran.`
            : "El conductor tiene varios usuarios en Silogtran: revísalo allí.",
        ],
      },
      datos: null,
    };

  const candidatos = logins ?? candidatosLogin(t);
  const form = await cli.consultarFormularioUsuario({
    logins: candidatos,
    sugerencias: [
      { campo: "ciudad_codigo", texto: t.ciudad?.nombre || "" },
      { campo: "ciudad_codigo", texto: VALORES_USUARIO.ciudadPorDefecto },
      { campo: "cencos_codigo", texto: VALORES_USUARIO.centroCaja },
    ],
  });

  // Ciudad del conductor si Silogtran la encuentra; si no, Santa Marta
  const [sugCiudad, sugDefecto, sugCaja] = [
    leerSugerencias(form.sugerencias[0], "ciudad_codigo"),
    leerSugerencias(form.sugerencias[1], "ciudad_codigo"),
    leerSugerencias(form.sugerencias[2], "cencos_codigo"),
  ];
  const propia = t.ciudad
    ? sugCiudad.find((s) => s.codigo === t.ciudad?.codigo)
    : undefined;
  const defecto =
    sugDefecto.find((s) => /^SANTA MARTA\b.*MAGDALENA/i.test(s.texto)) ??
    sugDefecto[0];
  const ciudad = propia
    ? { ...propia, porDefecto: false }
    : defecto
      ? { ...defecto, porDefecto: true }
      : null;
  const centroCaja = sugCaja.find(
    (s) => s.texto.toUpperCase() === VALORES_USUARIO.centroCaja,
  );
  const centrosCosto = pareja(
    opcionesSelect(form.html, "centrosDeCosto_listA[]"),
    VALORES_USUARIO.centroCosto,
  );
  const grupos = pareja(
    opcionesSelect(form.html, "usuarioGrupo_listA[]"),
    VALORES_USUARIO.grupo,
  );

  const loginsOcupados = candidatos.filter((l) =>
    loginOcupado(form.logins[l] ?? ""),
  );
  const login = candidatos.find((l) => !loginsOcupados.includes(l)) ?? null;

  // Celular1 de Silogtran; si no tiene 10 dígitos, el que se escriba
  const celular = celularValido(t.celular)
    ? t.celular
    : celularDigitado && celularValido(celularDigitado)
      ? celularDigitado
      : "";

  const impedimentos: string[] = [];
  if (!t.esConductor)
    impedimentos.push(
      "El tercero no está marcado como Conductor en Silogtran.",
    );
  if (!celular)
    impedimentos.push(
      `El conductor no tiene un celular de 10 dígitos en Silogtran${t.celular ? ` (tiene "${t.celular}")` : ""}: escríbelo para continuar.`,
    );
  if (!candidatos.length)
    impedimentos.push(
      "El conductor no tiene nombre o primer apellido en Silogtran.",
    );
  else if (!login)
    impedimentos.push(
      `Los logins ${candidatos.join(", ")} ya existen en Silogtran.`,
    );
  if (!ciudad) impedimentos.push("No se encontró la ciudad en Silogtran.");
  if (!centroCaja)
    impedimentos.push(
      "No se encontró el centro de caja PRINCIPAL en Silogtran.",
    );
  if (!centrosCosto)
    impedimentos.push(
      "No se encontró el centro de costo PRINCIPAL en Silogtran.",
    );
  if (!grupos)
    impedimentos.push("No se encontró el grupo CONDUCTOR en Silogtran.");

  const vista: VistaConductor = {
    documento,
    terceroCodigo,
    nombre: t.nombre,
    esConductor: t.esConductor,
    celular: celular || t.celular,
    celularValido: !!celular,
    pideCelular: !celular,
    ciudad,
    usuarioExistente: null,
    login,
    loginsOcupados,
    impedimentos,
  };
  return {
    vista,
    datos:
      ciudad && centroCaja && centrosCosto && grupos
        ? {
            nombre: t.nombre,
            ciudad,
            centroCaja,
            tercero: { codigo: terceroCodigo, texto: t.nombre },
            celular,
            centrosCosto,
            grupos,
          }
        : null,
  };
}

// ─── Modo demostración (sin Supabase): no toca Silogtran ─────────────────────

function vistaDemo(
  documento: string,
  login?: string,
  celular?: string,
): VistaConductor {
  // Un documento terminado en 1 simula un conductor que ya tiene usuario
  if (documento.endsWith("1"))
    return {
      documento,
      terceroCodigo: "9998",
      nombre: "CONDUCTOR CON USUARIO DEMO",
      esConductor: true,
      celular: "3000000000",
      celularValido: true,
      pideCelular: false,
      ciudad: null,
      usuarioExistente: { codigo: "1234", login: "CUSUARIO" },
      login: null,
      loginsOcupados: [],
      impedimentos: ["El conductor ya tiene el usuario CUSUARIO en Silogtran."],
    };
  return {
    documento,
    terceroCodigo: "9999",
    nombre: "CONDUCTOR DE PRUEBA DEMO",
    esConductor: true,
    ...celularDemo(documento, celular),
    ciudad: {
      codigo: "10653",
      texto: "SANTA MARTA - MAGDALENA - COLOMBIA",
      porDefecto: true,
    },
    usuarioExistente: null,
    login: login ?? "cprueba",
    loginsOcupados: [],
    impedimentos: celularDemo(documento, celular).pideCelular
      ? [
          "El conductor no tiene un celular de 10 dígitos en Silogtran: escríbelo para continuar.",
        ]
      : [],
  };
}

/** En demostración, un documento terminado en 2 no trae celular en Silogtran. */
function celularDemo(documento: string, celular?: string) {
  const valor = documento.endsWith("2")
    ? celular && celularValido(celular)
      ? celular
      : ""
    : "3000000000";
  return { celular: valor, celularValido: !!valor, pideCelular: !valor };
}

/** Consulta el conductor y arma lo que se grabaría. No modifica Silogtran. */
export async function consultarConductor(
  actor: Actor,
  documento: string,
): Promise<VistaConductor> {
  if (MODO_DEMO) return vistaDemo(documento);
  return conSilogtran(
    actor,
    async (cli) => (await preparar(cli, documento)).vista,
  );
}

/**
 * Crea el usuario del conductor en Silogtran con el login elegido. Vuelve a
 * consultar todo antes de grabar (no confía en lo que mostró la pantalla) y
 * confirma la creación buscando el login.
 */
export async function crearUsuario(
  actor: Actor,
  documento: string,
  login: string,
  /** Celular escrito a mano, solo si el de Silogtran no tiene 10 dígitos. */
  celular?: string,
): Promise<{ resultado: ResultadoCreacion; vista: VistaConductor | null }> {
  if (MODO_DEMO) {
    const vista = vistaDemo(documento, login, celular);
    if (vista.impedimentos.length)
      return {
        resultado: { estado: "error", mensaje: vista.impedimentos[0] },
        vista,
      };
    return {
      resultado: {
        estado: "creado",
        usuarioCodigo: "0",
        login,
        clave: "Demo2027",
        nombre: vista.nombre,
        mensaje: `Usuario ${login} creado (simulado: modo demostración).`,
      },
      vista,
    };
  }

  const clave = process.env.SILOG_CLAVE_USUARIO_NUEVO ?? "";
  if (!claveValida(clave))
    return {
      resultado: {
        estado: "error",
        mensaje: clave
          ? "La clave por defecto (SILOG_CLAVE_USUARIO_NUEVO) no cumple la política de Silogtran: mínimo 6 caracteres, con número, mayúscula y minúscula, y solo letras y números (sin *, ., # ni otros símbolos)."
          : "La clave por defecto de los usuarios nuevos no está configurada en el servidor (SILOG_CLAVE_USUARIO_NUEVO).",
      },
      vista: null,
    };

  return conSilogtran(actor, async (cli) => {
    const { vista, datos } = await preparar(cli, documento, [login], celular);
    if (vista.usuarioExistente)
      return {
        resultado: {
          estado: "existente",
          usuarioCodigo: vista.usuarioExistente.codigo,
          login: vista.usuarioExistente.login,
          mensaje: `El conductor ya tiene el usuario ${vista.usuarioExistente.login} (código ${vista.usuarioExistente.codigo}) en Silogtran.`,
        },
        vista,
      };
    if (vista.impedimentos.length || !datos)
      return {
        resultado: {
          estado: "error",
          mensaje: vista.impedimentos[0] ?? "No se puede crear el usuario.",
          detalles: vista.impedimentos,
        },
        vista,
      };

    const respuesta = await cli.grabarUsuario(
      camposUsuario({ ...datos, login, clave }),
    );
    // Confirmación: el login debe existir ahora, asociado a este tercero
    const creado = await cli.buscarUsuario({ login });
    const codigo =
      creado?.codigo || codigoUsuarioRespuesta(respuesta.url, respuesta.html);
    if (creado?.codigo)
      return {
        resultado: {
          estado: "creado",
          usuarioCodigo: codigo ?? creado.codigo,
          login,
          clave,
          nombre: vista.nombre,
          mensaje: `Usuario ${login} creado con éxito en Silogtran bajo el código ${codigo}.`,
        },
        vista,
      };
    const mensajes = mensajesRespuesta(respuesta.html);
    return {
      resultado: {
        estado: "error",
        mensaje:
          mensajes[0] ??
          "Silogtran no confirmó la creación del usuario. Revísalo en Basicos › Usuario antes de reintentar.",
        detalles: mensajes,
      },
      vista,
    };
  });
}

/**
 * Cambia la clave del usuario que ya tiene el conductor: en su formulario de
 * Silogtran llena clave, repetir clave y el motivo "Actualizacion contraseña".
 * El usuario se ubica de nuevo por documento (no se confía en la pantalla) y,
 * después de grabar, se verifica que sus grupos y centros de costo no cambien.
 * Sin `claveNueva` usa la clave por defecto (SILOG_CLAVE_USUARIO_NUEVO).
 */
export async function cambiarClave(
  actor: Actor,
  documento: string,
  claveNueva?: string,
): Promise<{ resultado: ResultadoCambioClave; tercero?: string }> {
  const clave = claveNueva || process.env.SILOG_CLAVE_USUARIO_NUEVO || "";
  if (!claveValida(clave))
    return {
      resultado: {
        estado: "error",
        mensaje: claveNueva
          ? "La clave no cumple la política de Silogtran: mínimo 6 caracteres, con número, mayúscula y minúscula, y solo letras y números."
          : "La clave por defecto (SILOG_CLAVE_USUARIO_NUEVO) no está configurada o no cumple la política de Silogtran.",
      },
    };

  if (MODO_DEMO)
    return {
      resultado: {
        estado: "cambiada",
        usuarioCodigo: "1234",
        login: "CUSUARIO",
        clave: claveNueva || "Demo2027",
        estadoAnterior: "INACTIVO",
        estadoUsuario: "ACTIVO",
      },
    };

  return conSilogtran(actor, async (cli) => {
    const ficha = await cli.fichaTerceroPorDocumento(documento);
    const t = parsearTercero(ficha.html);
    const tercero = t.codigo || ficha.codigo;
    const usuario = await cli.buscarUsuario({ terceroCodigo: tercero });
    if (!usuario)
      return {
        resultado: {
          estado: "error",
          mensaje: "El conductor no tiene usuario en Silogtran.",
        },
        tercero,
      };
    if (!usuario.codigo)
      return {
        resultado: {
          estado: "error",
          mensaje:
            "El conductor tiene varios usuarios en Silogtran: cambia la clave allí.",
        },
        tercero,
      };

    // Clave, motivo y Estado ACTIVO (el valor sale del propio formulario)
    const r = await cli.cambiarClaveUsuario(usuario.codigo, (formulario) =>
      camposCambioClave(clave, formulario),
    );
    const antes = asignacionesUsuario(r.antes);
    if (grabadoRechazado(r.html)) {
      const mensajes = mensajesRespuesta(r.html);
      return {
        resultado: {
          estado: "error",
          mensaje:
            "Silogtran no guardó el cambio. Revisa en Básicos › Usuario que el usuario tenga completos sus datos obligatorios (ciudad, centro caja, celular de 10 dígitos).",
          detalles: mensajes,
        },
        tercero,
      };
    }

    // Verificación: quedó ACTIVO y no cambiaron grupos ni centros de costo
    const despues = asignacionesUsuario(await cli.fichaUsuario(usuario.codigo));
    const igual = (a: string[], b: string[]) => a.join("|") === b.join("|");
    const avisos: string[] = [];
    if (despues.estado !== "ACTIVO")
      avisos.push(
        `El usuario quedó con estado ${despues.estado || "desconocido"}: márcalo ACTIVO en Silogtran.`,
      );
    if (
      !igual(antes.grupos, despues.grupos) ||
      !igual(antes.centrosCosto, despues.centrosCosto)
    )
      avisos.push(
        `Sus grupos o centros de costo cambiaron (antes: ${[...antes.grupos, ...antes.centrosCosto].join(", ") || "ninguno"}; ahora: ${[...despues.grupos, ...despues.centrosCosto].join(", ") || "ninguno"}). Revísalo en Silogtran.`,
      );
    return {
      resultado: {
        estado: "cambiada",
        usuarioCodigo: usuario.codigo,
        login: despues.login || usuario.login,
        clave,
        estadoAnterior: antes.estado,
        estadoUsuario: despues.estado,
        ...(avisos.length && { aviso: avisos.join(" ") }),
      },
      tercero,
    };
  });
}
