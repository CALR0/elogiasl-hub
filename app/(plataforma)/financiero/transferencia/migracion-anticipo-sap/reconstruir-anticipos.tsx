"use client";

import { useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  Layers,
  LoaderCircle,
  Play,
  ReceiptText,
  RotateCcw,
  Search,
  Shield,
  TriangleAlert,
} from "lucide-react";
import { Aviso } from "@/components/ui/aviso";
import { Button } from "@/components/ui/button";
import { useEstadoSesion } from "@/components/sesion/memoria-sesion";
import { entradasUnicas, type TipoBusqueda } from "@/lib/anticipos/planilla";
import { fechaHora } from "@/lib/utils";
import { cx } from "@/lib/utils";

/*
 * Reconstruir anticipos desde Silogtran cuando el Log de la Interfaz vino
 * vacio (incidente del 2026-12-21). Lee la pantalla del consolidado para
 * extraer los campos del payload (ver lib/anticipos/reconstruir.ts) y reserva
 * en `anticipos_reconstruidos` para garantizar idempotencia (una planilla +
 * comprobante + documento solo se migra una vez desde el HUB).
 */

const CABECERAS = { "content-type": "application/json", "x-portal": "1" };

interface Candidato {
  transferencia: string;
  consolidado: string;
  planilla: string;
  comprobanteEgreso: string;
  valorTexto: string;
  wrbtr: string;
  /** Documento del POSEEDOR del manifiesto (el que va como Lifnr a SAP). */
  documento: string;
  /** Nombre del POSEEDOR del manifiesto. */
  nombre: string;
  /** Beneficiario de la transferencia (quien recibio en banco); contexto. */
  beneficiario: { documento: string; nombre: string } | null;
  tipoComprobante: string;
  budat: string;
  yaReconstruido: boolean;
  enLogInterfaz: boolean;
  reconstruidoPrevio?: {
    id: string;
    estado: string;
    creadoPor: string | null;
    creadoEn: string;
  };
  reintentoDeLifnrErrado?: {
    lifnrAnterior: string;
    estadoAnterior: string;
    creadoEn: string;
  };
}

interface FilaResultado {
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
  id: string | null;
}

export function ReconstruirAnticipos({ simulado }: { simulado: boolean }) {
  const [tipo, setTipo] = useEstadoSesion<TipoBusqueda>(
    "anticipos-recon.tipo",
    "planilla",
  );
  const [texto, setTexto] = useEstadoSesion("anticipos-recon.texto", "");
  const [candidatos, setCandidatos] = useEstadoSesion<Candidato[]>(
    "anticipos-recon.candidatos",
    [],
  );
  const [seleccion, setSeleccion] = useEstadoSesion<Record<string, boolean>>(
    "anticipos-recon.seleccion",
    {},
  );
  const [resultados, setResultados] = useEstadoSesion<FilaResultado[]>(
    "anticipos-recon.resultados",
    [],
  );
  const [aviso, setAviso] = useEstadoSesion<string | undefined>(
    "anticipos-recon.aviso",
    undefined,
  );
  const [error, setError] = useState<string | undefined>(undefined);
  const [cargando, setCargando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const { unicas, duplicadas } = entradasUnicas(texto, tipo);
  const etiqueta = tipo === "planilla" ? "planilla" : "consolidado";

  function claveCandidato(c: Candidato) {
    return `${c.planilla}|${c.comprobanteEgreso}|${c.documento}`;
  }

  async function buscar() {
    if (!unicas.length || cargando) return;
    setCargando(true);
    setError(undefined);
    setAviso(undefined);
    setResultados([]);
    const acumulados: Candidato[] = [];
    const avisos: string[] = [];
    for (const v of unicas) {
      try {
        const res = await fetch("/api/anticipos/reconstruir", {
          method: "POST",
          headers: CABECERAS,
          body: JSON.stringify({ accion: "preview", tipo, valor: v }),
        });
        if (res.status === 401) {
          const login = new URL("/login", window.location.origin);
          login.searchParams.set("next", window.location.pathname);
          window.location.assign(login.href);
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          avisos.push(`${v}: ${data.error || "Error"}`);
          continue;
        }
        if (data.mensaje) avisos.push(`${v}: ${data.mensaje}`);
        acumulados.push(...((data.candidatos ?? []) as Candidato[]));
      } catch (e) {
        avisos.push(`${v}: ${(e as Error).message}`);
      }
    }
    // Marco por defecto los que NO esten ya reconstruidos ni esten ya en el Log
    const nuevaSeleccion: Record<string, boolean> = {};
    for (const c of acumulados)
      nuevaSeleccion[claveCandidato(c)] =
        !c.yaReconstruido && !c.enLogInterfaz;
    setCandidatos(acumulados);
    setSeleccion(nuevaSeleccion);
    if (avisos.length) setAviso(avisos.join(" · "));
    setCargando(false);
  }

  async function enviar() {
    const aEnviar = candidatos.filter(
      (c) => seleccion[claveCandidato(c)] && !c.yaReconstruido,
    );
    if (!aEnviar.length || enviando) return;
    setEnviando(true);
    setError(undefined);
    try {
      const res = await fetch("/api/anticipos/reconstruir", {
        method: "POST",
        headers: CABECERAS,
        body: JSON.stringify({
          accion: "enviar",
          tipo,
          // Lo pide el route para la auditoria y el candado; cuando son varios
          // se envian todos en una sola llamada con el primer valor del lote
          // como "entidad" (la auditoria desglosa por fila).
          valor: unicas[0] ?? aEnviar[0].planilla,
          candidatos: aEnviar,
        }),
      });
      if (res.status === 401) {
        const login = new URL("/login", window.location.origin);
        login.searchParams.set("next", window.location.pathname);
        window.location.assign(login.href);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Error enviando la reconstruccion.");
      } else {
        setResultados((data.filas ?? []) as FilaResultado[]);
        // Actualizo los candidatos: los que se enviaron ya quedan como yaReconstruidos
        const enviadosExitosos = new Set<string>();
        for (const f of (data.filas ?? []) as FilaResultado[])
          if (f.estado === "Reconstruido" || f.estado === "YaMigrado")
            enviadosExitosos.add(
              `${f.planilla}|${f.comprobanteEgreso}|${f.documento}`,
            );
        setCandidatos(
          candidatos.map((c) =>
            enviadosExitosos.has(claveCandidato(c))
              ? { ...c, yaReconstruido: true }
              : c,
          ),
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  function limpiar() {
    setTexto("");
    setCandidatos([]);
    setSeleccion({});
    setResultados([]);
    setError(undefined);
    setAviso(undefined);
  }

  const seleccionables = candidatos.filter(
    (c) => !c.yaReconstruido && !c.enLogInterfaz,
  );
  const seleccionados = seleccionables.filter(
    (c) => seleccion[claveCandidato(c)],
  ).length;
  const yaReconstruidos = candidatos.filter((c) => c.yaReconstruido).length;
  const enLog = candidatos.filter((c) => c.enLogInterfaz).length;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(300px,360px)_1fr] lg:items-start">
      {/* Controles */}
      <div className="space-y-4 lg:sticky lg:top-20">
        <section className="bg-card space-y-3 rounded-xl border p-5">
          <div className="flex items-start gap-2">
            <Shield
              className="text-primary mt-0.5 size-5 shrink-0"
              aria-hidden
            />
            <div>
              <h2 className="text-sm font-semibold">Reconstruir anticipos</h2>
              <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                Solo cuando Silogtran no tiene el payload en el Log de la
                Interfaz. Toma los datos de la pantalla del consolidado y envía
                a SAP un anticipo con ID nuevo. Idempotente: una planilla +
                comprobante + beneficiario solo se migra una vez desde aquí.
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Buscar por"
            className="bg-muted inline-flex rounded-lg p-1"
          >
            {(
              [
                ["planilla", "Por planilla", ReceiptText],
                ["consolidado", "Por consolidado", Layers],
              ] as const
            ).map(([valor, textoBtn, Icono]) => (
              <button
                key={valor}
                type="button"
                role="tab"
                aria-selected={tipo === valor}
                disabled={cargando || enviando}
                onClick={() => setTipo(valor)}
                className={cx(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors disabled:opacity-60",
                  tipo === valor
                    ? "bg-card shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icono className="size-4" aria-hidden />
                {textoBtn}
              </button>
            ))}
          </div>

          <label htmlFor="valores-recon" className="mt-2 block text-sm font-medium">
            {tipo === "planilla"
              ? "Listado de planillas"
              : "Listado de consolidados"}
          </label>
          <textarea
            id="valores-recon"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            disabled={cargando || enviando}
            rows={6}
            spellCheck={false}
            placeholder={
              tipo === "planilla"
                ? "Ej.: 0101231533, 0101232405"
                : "Ej.: 21103, 21106"
            }
            className="border-input bg-card placeholder:text-muted-foreground/70 focus-visible:border-primary mt-1 w-full resize-y rounded-lg border px-3 py-2.5 font-mono text-sm transition-colors outline-none"
          />
          <p className="text-muted-foreground mt-1 text-xs">
            Separa con coma, espacio o salto de línea ·{" "}
            <span className="text-foreground font-medium">{unicas.length}</span>{" "}
            {etiqueta}
            {unicas.length === 1 ? "" : "s"}
            {duplicadas > 0 ? " únicas" : ""}
          </p>

          <div className="flex gap-2 pt-1">
            <Button
              className="flex-1"
              onClick={() => void buscar()}
              disabled={cargando || enviando || !unicas.length}
            >
              {cargando ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
              ) : (
                <Search className="size-4" aria-hidden />
              )}
              {cargando ? "Buscando…" : "Buscar candidatos"}
            </Button>
            <Button
              variante="secundario"
              onClick={limpiar}
              disabled={cargando || enviando}
              aria-label="Limpiar"
              title="Limpiar"
            >
              <RotateCcw className="size-4" aria-hidden />
            </Button>
          </div>

          {error && <Aviso tipo="error">{error}</Aviso>}
          {aviso && (
            <p className="bg-construccion-bg text-construccion flex items-start gap-2 rounded-lg px-3 py-2 text-xs">
              <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
              {aviso}
            </p>
          )}

          {simulado && (
            <p className="text-muted-foreground border-t pt-3 text-xs leading-relaxed">
              Envío a SAP en modo simulado: falta X_API_KEY, así que la
              reconstrucción no crea nada en SAP (pero sí reserva en la BD).
            </p>
          )}
        </section>
      </div>

      {/* Resultados */}
      <section aria-labelledby="titulo-recon" className="min-w-0 space-y-4">
        {candidatos.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="titulo-recon" className="font-semibold tracking-tight">
                Candidatos ({candidatos.length})
                {yaReconstruidos > 0 && (
                  <span className="text-muted-foreground ml-2 text-sm font-normal">
                    · {yaReconstruidos} ya reconstruido
                    {yaReconstruidos === 1 ? "" : "s"}
                  </span>
                )}
                {enLog > 0 && (
                  <span className="text-muted-foreground ml-2 text-sm font-normal">
                    · {enLog} en el Log (usa Migrar)
                  </span>
                )}
              </h2>
              <Button
                onClick={() => void enviar()}
                disabled={enviando || !seleccionados}
              >
                {enviando ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Play className="size-4" aria-hidden />
                )}
                {enviando
                  ? "Reconstruyendo…"
                  : `Reconstruir y enviar (${seleccionados})`}
              </Button>
            </div>

            <div className="bg-card overflow-hidden rounded-xl border">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-muted/50 text-muted-foreground text-xs">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 text-left font-medium">
                        <input
                          type="checkbox"
                          aria-label="Seleccionar todos"
                          checked={
                            seleccionables.length > 0 &&
                            seleccionables.every(
                              (c) => seleccion[claveCandidato(c)],
                            )
                          }
                          onChange={(e) => {
                            const todos: Record<string, boolean> = {
                              ...seleccion,
                            };
                            for (const c of seleccionables)
                              todos[claveCandidato(c)] = e.target.checked;
                            setSeleccion(todos);
                          }}
                        />
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-left font-medium">
                        Acreedor (va a SAP)
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-left font-medium">
                        Planilla
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-left font-medium">
                        Consolidado
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-left font-medium">
                        Comprobante
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">
                        Valor
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-left font-medium">
                        Tipo
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-left font-medium">
                        Estado
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {candidatos.map((c) => {
                      const k = claveCandidato(c);
                      return (
                        <tr key={k} className="align-top">
                          <td className="px-3 py-3">
                            <input
                              type="checkbox"
                              aria-label="Seleccionar"
                              disabled={c.yaReconstruido || c.enLogInterfaz}
                              checked={
                                !!seleccion[k] &&
                                !c.yaReconstruido &&
                                !c.enLogInterfaz
                              }
                              onChange={(e) =>
                                setSeleccion({
                                  ...seleccion,
                                  [k]: e.target.checked,
                                })
                              }
                            />
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-medium">{c.nombre || "—"}</div>
                            <div className="text-muted-foreground font-mono text-xs">
                              {c.documento}
                            </div>
                            {c.beneficiario && (
                              <div className="text-muted-foreground mt-1 text-[11px] leading-tight">
                                <span className="italic">
                                  Transferencia la cobró:
                                </span>{" "}
                                {c.beneficiario.nombre}{" "}
                                <span className="font-mono">
                                  ({c.beneficiario.documento})
                                </span>
                              </div>
                            )}
                            {c.reintentoDeLifnrErrado && (
                              <div className="text-construccion mt-1 text-[11px] leading-tight">
                                ⚠ Reintento: antes se envió con acreedor{" "}
                                <span className="font-mono">
                                  {c.reintentoDeLifnrErrado.lifnrAnterior}
                                </span>{" "}
                                (SAP lo rechazó: no existe).
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono">{c.planilla}</td>
                          <td className="px-3 py-3 font-mono">{c.consolidado}</td>
                          <td className="px-3 py-3 font-mono text-xs">
                            {c.comprobanteEgreso}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            {c.valorTexto}
                          </td>
                          <td className="px-3 py-3 text-xs">
                            {c.tipoComprobante || "—"}
                          </td>
                          <td className="px-3 py-3">
                            {c.yaReconstruido ? (
                              <span className="bg-secondary text-accent-foreground inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
                                <CircleCheck className="size-3" aria-hidden />
                                Ya reconstruido
                                {c.reconstruidoPrevio?.creadoEn && (
                                  <span className="text-muted-foreground ml-1 font-normal">
                                    · {fechaHora(c.reconstruidoPrevio.creadoEn)}
                                  </span>
                                )}
                              </span>
                            ) : c.enLogInterfaz ? (
                              <span className="bg-construccion-bg text-construccion inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
                                <TriangleAlert className="size-3" aria-hidden />
                                En el Log · usa Migrar
                              </span>
                            ) : (
                              <span className="text-muted-foreground text-xs">
                                Listo para enviar
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {resultados.length > 0 && (
              <div className="space-y-2 pt-2">
                <h3 className="font-semibold tracking-tight">Resultados del envío</h3>
                <div className="bg-card overflow-hidden rounded-xl border">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead className="bg-muted/50 text-muted-foreground text-xs">
                        <tr>
                          <th className="px-3 py-2.5 text-left font-medium">
                            Acreedor
                          </th>
                          <th className="px-3 py-2.5 text-left font-medium">
                            Planilla
                          </th>
                          <th className="px-3 py-2.5 text-left font-medium">
                            Estado
                          </th>
                          <th className="px-3 py-2.5 text-left font-medium">
                            HTTP
                          </th>
                          <th className="px-3 py-2.5 text-left font-medium">
                            Respuesta
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {resultados.map((f, i) => (
                          <tr key={i} className="align-top">
                            <td className="px-3 py-3">
                              <div className="font-medium">
                                {f.nombre || "—"}
                              </div>
                              <div className="text-muted-foreground font-mono text-xs">
                                {f.documento}
                              </div>
                            </td>
                            <td className="px-3 py-3 font-mono">{f.planilla}</td>
                            <td className="px-3 py-3">
                              <EstadoRecon fila={f} />
                            </td>
                            <td className="px-3 py-3 font-mono text-xs">
                              {f.httpStatus ?? (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="max-w-md px-3 py-3">
                              <p className="break-words">{f.mensaje}</p>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="bg-card text-muted-foreground flex min-h-64 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-10 text-center text-sm">
            <Shield className="size-6" aria-hidden />
            <p className="text-foreground font-medium">
              Aún no hay candidatos
            </p>
            <p>
              Escribe una planilla o consolidado y pulsa{" "}
              <span className="font-medium">Buscar candidatos</span>.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

function EstadoRecon({ fila }: { fila: FilaResultado }) {
  const estilos = {
    Reconstruido: {
      clases: "bg-secondary text-accent-foreground",
      icono: CircleCheck,
    },
    YaMigrado: {
      clases: "bg-construccion-bg text-construccion",
      icono: TriangleAlert,
    },
    Duplicado: {
      clases: "bg-construccion-bg text-construccion",
      icono: TriangleAlert,
    },
    Error: { clases: "bg-destructive/8 text-destructive", icono: CircleAlert },
  }[fila.estado];
  const Icono = estilos.icono;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span
        className={cx(
          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
          estilos.clases,
        )}
      >
        <Icono className="size-3" aria-hidden />
        {fila.estado === "YaMigrado" ? "Ya reconstruido" : fila.estado}
      </span>
      {fila.simulado && (
        <span className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[10px] font-medium">
          Simulado
        </span>
      )}
    </span>
  );
}
