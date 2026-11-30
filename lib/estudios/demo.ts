import "server-only";
import type { Estudio, NivelHallazgo, SolicitudResumen } from "./tipos";

/**
 * Almacén en memoria para MODO DEMO. Se guarda en globalThis para sobrevivir
 * a la recarga en caliente de `next dev`. Nunca se usa con Supabase.
 */

interface AlmacenEstudios {
  solicitudes: Estudio[];
  siguienteNumero: number;
}

const CLAVE = Symbol.for("elogiahub.estudios.demo");

function crear(): AlmacenEstudios {
  return { solicitudes: [], siguienteNumero: 1 };
}

export function almacenEstudios(): AlmacenEstudios {
  const g = globalThis as unknown as Record<symbol, AlmacenEstudios>;
  if (!g[CLAVE]) g[CLAVE] = crear();
  return g[CLAVE];
}

/** Proyecta Estudio → fila de "Mis solicitudes" (sin descripción de hallazgos). */
export function aResumen(e: Estudio): SolicitudResumen {
  const conteo: Partial<Record<Exclude<NivelHallazgo, "sin_hallazgo">, number>> =
    {};
  let total = 0;
  for (const c of e.consultas) {
    for (const h of c.hallazgos) {
      conteo[h.nivel] = (conteo[h.nivel] ?? 0) + 1;
      total++;
    }
  }
  return {
    id: e.id,
    numero: e.numero,
    modulo: e.modulo,
    tipo: e.consultas.length > 1 ? "combo" : "individual",
    descripcion: e.descripcion,
    estado: e.estado,
    fecha: e.fecha,
    decision: e.decision,
    comentario: e.comentario,
    decididaAt: null,
    entrada: {
      placa: null,
      tipoDocPropietario: null,
      documentoPropietario: null,
      tipoDocTenedor: null,
      documentoTenedor: null,
      tipoDocConductor: null,
      documentoConductor: null,
      placaRemolque: null,
      tipoDocPropietarioRemolque: null,
      documentoPropietarioRemolque: null,
      incluirAntecedentes: false,
    },
    conteoHallazgos: conteo,
    totalHallazgos: total,
  };
}
