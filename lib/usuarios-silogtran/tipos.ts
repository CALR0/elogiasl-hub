/** Login aceptable para Silogtran: minúsculas y números, 3 a 20, empieza por letra. */
export const loginValido = (l: string) => /^[a-z][a-z0-9]{2,19}$/.test(l);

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
  appDespachos:
    "https://play.google.com/store/apps/details?id=net.colombiasoftware.gestion_despacho",
  appChecklist:
    "https://play.google.com/store/apps/details?id=co.colombiasoftware.silogtranchecklist",
  checklistWeb:
    "https://construproyec.colombiasoftware.net/index.php?page=Despacho.Checklist.Home",
} as const;
