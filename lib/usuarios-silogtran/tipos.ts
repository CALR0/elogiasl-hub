/** Login aceptable para Silogtran: minúsculas y números, 3 a 20, empieza por letra. */
export const loginValido = (l: string) => /^[a-z][a-z0-9]{2,19}$/.test(l);

/**
 * Política de clave de Silogtran AL CREAR: mínimo 6, con número, mayúscula y
 * minúscula, y SOLO letras y números. Un símbolo (*, ., #…) hace que
 * Silogtran responda "El registro NO ha sido guardado!" sin decir por qué.
 */
export const claveValida = (c: string) =>
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])[a-zA-Z\d]{6,}$/.test(c);

/**
 * Política de clave AL CAMBIAR en Silogtran (la que exige su pantalla de
 * "Actualizar contraseña" al entrar por primera vez): mínimo 10 caracteres,
 * mayúscula + minúscula + dígito + al menos un símbolo (no alfanumérico).
 *
 * Es ESTRICTAMENTE más fuerte que `claveValida`: las claves que pasan la
 * create no pasan la change (les falta el símbolo). Si se envía una clave
 * sin símbolo al cambiar, Silogtran responde "grabado con éxito" pero
 * silenciosamente DEJA la clave anterior intacta, así que hay que validar
 * del lado del HUB antes de grabar.
 */
export const claveValidaCambio = (c: string) =>
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{10,}$/.test(c);

/**
 * Genera una clave aleatoria que cumple `claveValidaCambio`: 12 caracteres,
 * garantizando una mayúscula, una minúscula, un dígito y un símbolo.
 * Para el servidor usa crypto.getRandomValues; en navegador también existe.
 */
export function generarClaveAleatoria(longitud = 12): string {
  const minus = "abcdefghijkmnpqrstuvwxyz"; // sin l/o para evitar confusión
  const mayus = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sin I/O
  const digitos = "23456789"; // sin 0/1
  const simbolos = "*.#$@!?-_+";
  const todos = minus + mayus + digitos + simbolos;
  const bytes = new Uint8Array(Math.max(longitud, 10));
  crypto.getRandomValues(bytes);
  const pick = (alfabeto: string, i: number) =>
    alfabeto[bytes[i] % alfabeto.length];
  // Fijo las primeras 4 posiciones para garantizar cada categoría
  const partes = [
    pick(minus, 0),
    pick(mayus, 1),
    pick(digitos, 2),
    pick(simbolos, 3),
  ];
  for (let i = 4; i < longitud; i++) partes.push(pick(todos, i));
  // Shuffle Fisher-Yates para que las categorías no estén siempre al inicio
  const extra = new Uint8Array(longitud);
  crypto.getRandomValues(extra);
  for (let i = partes.length - 1; i > 0; i--) {
    const j = extra[i] % (i + 1);
    [partes[i], partes[j]] = [partes[j], partes[i]];
  }
  const clave = partes.join("");
  // Garantía: si por mala suerte del shuffle quedó inválida (imposible por
  // construcción, pero por si acaso), reintenta
  return claveValidaCambio(clave) ? clave : generarClaveAleatoria(longitud);
}

/** Lo que se va a grabar en Silogtran para un conductor (o por qué no se puede). */
export interface VistaConductor {
  documento: string;
  terceroCodigo: string;
  nombre: string;
  esConductor: boolean;
  celular: string;
  celularValido: boolean;
  /** Silogtran no tiene un celular de 10 dígitos: hay que escribirlo. */
  pideCelular: boolean;
  ciudad: { codigo: string; texto: string; porDefecto: boolean } | null;
  /** Usuario que ya tiene el conductor en Silogtran (código vacío = tiene varios). */
  usuarioExistente: { codigo: string; login: string } | null;
  /** Primer login libre de los candidatos (null si todos están ocupados). */
  login: string | null;
  loginsOcupados: string[];
  /** Todos los candidatos evaluados, en orden de preferencia. Sirve para
   *  reintentar con alternativas si el elegido colisiona con otro tercero
   *  entre la consulta y la grabación. */
  candidatos: string[];
  /** Por qué no se puede crear (vacío = se puede). */
  impedimentos: string[];
}

export type ResultadoCreacion =
  | {
      estado: "creado";
      usuarioCodigo: string;
      login: string;
      /** Clave inicial, para entregarla al conductor (nunca va a Auditoría). */
      clave: string;
      nombre: string;
      mensaje: string;
    }
  | {
      estado: "existente";
      usuarioCodigo: string;
      login: string;
      mensaje: string;
    }
  | { estado: "error"; mensaje: string; detalles?: string[] };

/** Resultado de cambiar la clave de un usuario existente. */
export type ResultadoCambioClave =
  | {
      estado: "cambiada";
      usuarioCodigo: string;
      login: string;
      /** Clave nueva, para entregarla al conductor (nunca va a Auditoría). */
      clave: string;
      /** Estado del usuario antes y después (siempre se graba ACTIVO). */
      estadoAnterior: string;
      estadoUsuario: string;
      /** Algo que revisar en Silogtran (p. ej. cambiaron sus grupos). */
      aviso?: string;
    }
  | { estado: "error"; mensaje: string; detalles?: string[] };

/**
 * Resultado del registro público (lo ve el conductor). Nunca trae el nombre
 * completo ni el documento: solo el primer nombre y primer apellido, para que
 * confirme que es él antes de crear el usuario.
 */
export type ResultadoRegistro =
  | { estado: "creado"; nombre: string; login: string; clave: string }
  | { estado: "existente"; nombre: string; login: string }
  | {
      /**
       * Vista previa de lo que Silogtran tiene del conductor. El conductor
       * confirma que es él antes de crear el usuario. Nunca incluye el
       * documento ni el celular completo.
       */
      estado: "confirmar";
      nombre: string;
      apellido: string;
      ciudad: string | null;
      /** True si Silogtran no tiene celular de 10 dígitos: el conductor lo escribe. */
      pideCelular: boolean;
      /** Aviso inline, p. ej. cuando el celular que digitó no es válido. */
      aviso?: string;
    }
  | {
      /**
       * - `ocupado`: otra solicitud con el MISMO documento se está procesando.
       * - `pausa`: la cuenta de servicio Silogtran está pausada por errores.
       * - `limite`: se superó el límite de intentos por documento, IP u hora.
       * - `no_verificado`: el documento no aparece como Conductor en Silogtran.
       * - `no_disponible`: faltan datos para crear el usuario (ej. todos los
       *   logins ocupados, ciudad desconocida, grupo CONDUCTOR inexistente).
       * - `error`: cualquier otro fallo.
       */
      estado:
        | "ocupado"
        | "pausa"
        | "limite"
        | "no_verificado"
        | "no_disponible"
        | "error";
      mensaje: string;
    };

/** Lo que se le entrega al conductor junto con sus credenciales. */
export const ENLACES_CONDUCTOR = {
  appChecklist:
    "https://play.google.com/store/apps/details?id=co.colombiasoftware.silogtranchecklist",
  checklistWeb:
    "https://construproyec.colombiasoftware.net/index.php?page=Despacho.Checklist.Home",
  manualChecklist: "/manuales/manual-checklist-preoperacional-conductores.pdf",
} as const;
