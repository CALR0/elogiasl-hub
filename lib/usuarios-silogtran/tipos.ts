/** Login aceptable para Silogtran: minúsculas y números, 3 a 20, empieza por letra. */
export const loginValido = (l: string) => /^[a-z][a-z0-9]{2,19}$/.test(l);

/**
 * Política de clave de Silogtran, la misma expresión de su validador
 * (validador_clave): mínimo 6, con número, mayúscula y minúscula, y SOLO
 * letras y números. Un símbolo (*, ., #…) hace que Silogtran responda
 * "El registro NO ha sido guardado!" sin decir por qué.
 */
export const claveValida = (c: string) =>
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])[a-zA-Z\d]{6,}$/.test(c);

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
 * completo ni el documento: solo el primer nombre, para saludarlo.
 */
export type ResultadoRegistro =
  | { estado: "creado"; nombre: string; login: string; clave: string }
  | { estado: "existente"; nombre: string; login: string }
  /** No tiene celular de 10 dígitos en Silogtran: el conductor lo escribe. */
  | { estado: "pide_celular"; nombre: string }
  | {
      estado: "no_verificado" | "no_disponible" | "limite" | "error";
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
