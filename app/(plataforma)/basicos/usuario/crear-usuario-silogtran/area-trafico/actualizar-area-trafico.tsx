"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  Play,
  RefreshCcw,
  TriangleAlert,
  UserCheck,
} from "lucide-react";
import { Aviso } from "@/components/ui/aviso";
import { Button } from "@/components/ui/button";
import { fechaHora } from "@/lib/utils";
import { cx } from "@/lib/utils";

/*
 * Utilidad temporal: lista los candidatos (GET) y los procesa en lotes
 * pequeños (POST) con progreso visible. El servidor es idempotente: si el
 * área ya es TRAFICO, no toca nada y lo marca como "YaTrafico". No hay que
 * preocuparse por correr la misma operación dos veces.
 */

const CABECERAS = { "content-type": "application/json", "x-portal": "1" };
const LOTE = 5; // cuántos se procesan por request HTTP

interface Candidato {
  usuarioCodigo: string | null;
  login: string | null;
  nombre: string | null;
  terceroCodigo: string | null;
  creadoEn: string;
  origen: "coordinador" | "publico";
}

interface Resultado {
  usuarioCodigo: string | null;
  login: string | null;
  nombre: string | null;
  estado: "Actualizado" | "YaTrafico" | "NoEncontrado" | "Error";
  areaAnterior: string | null;
  mensaje: string;
}

export function ActualizarAreaTrafico() {
  const [candidatos, setCandidatos] = useState<Candidato[]>([]);
  const [seleccion, setSeleccion] = useState<Record<string, boolean>>({});
  const [resultados, setResultados] = useState<Record<string, Resultado>>({});
  const [cargando, setCargando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [progreso, setProgreso] = useState<{ hecho: number; total: number } | null>(
    null,
  );
  const [error, setError] = useState<string | undefined>(undefined);

  function clave(c: Candidato) {
    return (
      c.usuarioCodigo ||
      (c.login ? `l:${c.login}` : null) ||
      `t:${c.terceroCodigo || Math.random()}`
    );
  }

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(undefined);
    try {
      const res = await fetch("/api/usuarios-silogtran/area-trafico", {
        headers: CABECERAS,
      });
      if (res.status === 401) {
        const login = new URL("/login", window.location.origin);
        login.searchParams.set("next", window.location.pathname);
        window.location.assign(login.href);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Error cargando candidatos.");
        return;
      }
      const lista = (data.candidatos ?? []) as Candidato[];
      setCandidatos(lista);
      // Por defecto selecciono todos
      const s: Record<string, boolean> = {};
      for (const c of lista) s[clave(c)] = true;
      setSeleccion(s);
      setResultados({});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    // Carga inicial del listado: pattern estandar de data-fetch en cliente.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar]);

  async function procesar() {
    const aProcesar = candidatos.filter((c) => seleccion[clave(c)]);
    if (!aProcesar.length || procesando) return;
    setProcesando(true);
    setError(undefined);
    setProgreso({ hecho: 0, total: aProcesar.length });
    const nuevos: Record<string, Resultado> = {};
    try {
      for (let i = 0; i < aProcesar.length; i += LOTE) {
        const lote = aProcesar.slice(i, i + LOTE);
        const res = await fetch("/api/usuarios-silogtran/area-trafico", {
          method: "POST",
          headers: CABECERAS,
          body: JSON.stringify({ candidatos: lote }),
        });
        if (res.status === 401) {
          const login = new URL("/login", window.location.origin);
          login.searchParams.set("next", window.location.pathname);
          window.location.assign(login.href);
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || "Error procesando el lote.");
          break;
        }
        const filas = (data.resultados ?? []) as Resultado[];
        for (let j = 0; j < lote.length; j++) {
          const c = lote[j];
          const r = filas[j];
          if (r) nuevos[clave(c)] = r;
        }
        setResultados((prev) => ({ ...prev, ...nuevos }));
        setProgreso({ hecho: Math.min(i + LOTE, aProcesar.length), total: aProcesar.length });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProcesando(false);
      setProgreso(null);
    }
  }

  const seleccionados = candidatos.filter((c) => seleccion[clave(c)]).length;
  const resumen = Object.values(resultados).reduce(
    (acc, r) => {
      acc[r.estado] = (acc[r.estado] ?? 0) + 1;
      return acc;
    },
    {} as Record<Resultado["estado"], number>,
  );

  const pct = progreso?.total
    ? Math.round((progreso.hecho / progreso.total) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <section className="bg-card space-y-4 rounded-xl border p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold tracking-tight">
              Candidatos ({candidatos.length})
            </h2>
            <p className="text-muted-foreground mt-0.5 text-xs">
              De `audit_logs`: usuarios de conductor creados desde el HUB
              (módulo coordinador o registro público). El servidor verifica el
              área real en Silogtran antes de tocar: si ya está en TRAFICO, no
              hace nada.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variante="secundario"
              onClick={() => void cargar()}
              disabled={cargando || procesando}
            >
              {cargando ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
              ) : (
                <RefreshCcw className="size-4" aria-hidden />
              )}
              Recargar
            </Button>
            <Button
              onClick={() => void procesar()}
              disabled={cargando || procesando || !seleccionados}
            >
              {procesando ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
              ) : (
                <Play className="size-4" aria-hidden />
              )}
              {procesando
                ? "Procesando…"
                : `Actualizar a TRAFICO (${seleccionados})`}
            </Button>
          </div>
        </div>

        {progreso && (
          <div role="status">
            <div className="text-muted-foreground mb-1 flex justify-between text-xs tabular-nums">
              <span>
                Procesando {progreso.hecho} de {progreso.total}
              </span>
              <span>{pct}%</span>
            </div>
            <div className="bg-muted h-1.5 overflow-hidden rounded-full">
              <div
                className="bg-primary h-full rounded-full transition-[width] duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {error && <Aviso tipo="error">{error}</Aviso>}

        {Object.keys(resultados).length > 0 && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["Actualizado", "text-primary", CircleCheck],
                ["YaTrafico", "text-muted-foreground", UserCheck],
                ["NoEncontrado", "text-construccion", TriangleAlert],
                ["Error", "text-destructive", CircleAlert],
              ] as const
            ).map(([k, color, Icono]) => (
              <div key={k} className="bg-muted/30 rounded-lg px-3 py-2">
                <dt className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <Icono className={cx("size-3.5", color)} aria-hidden />
                  {k === "YaTrafico"
                    ? "Ya era TRAFICO"
                    : k === "NoEncontrado"
                      ? "No encontrado"
                      : k}
                </dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums">
                  {resumen[k] ?? 0}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {candidatos.length > 0 ? (
        <div className="bg-card overflow-hidden rounded-xl border">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-muted/50 text-muted-foreground text-xs">
                <tr>
                  <th className="px-3 py-2.5 text-left font-medium">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos"
                      checked={
                        candidatos.length > 0 &&
                        candidatos.every((c) => seleccion[clave(c)])
                      }
                      onChange={(e) => {
                        const s: Record<string, boolean> = {};
                        for (const c of candidatos) s[clave(c)] = e.target.checked;
                        setSeleccion(s);
                      }}
                    />
                  </th>
                  <th className="px-3 py-2.5 text-left font-medium">Conductor</th>
                  <th className="px-3 py-2.5 text-left font-medium">Login</th>
                  <th className="px-3 py-2.5 text-left font-medium">
                    Usuario / Tercero
                  </th>
                  <th className="px-3 py-2.5 text-left font-medium">Origen</th>
                  <th className="px-3 py-2.5 text-left font-medium">
                    Creado en HUB
                  </th>
                  <th className="px-3 py-2.5 text-left font-medium">Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {candidatos.map((c) => {
                  const k = clave(c);
                  const r = resultados[k];
                  return (
                    <tr key={k} className="align-top">
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label="Seleccionar"
                          checked={!!seleccion[k]}
                          disabled={procesando}
                          onChange={(e) =>
                            setSeleccion({ ...seleccion, [k]: e.target.checked })
                          }
                        />
                      </td>
                      <td className="px-3 py-3 font-medium">
                        {c.nombre || "—"}
                      </td>
                      <td className="px-3 py-3 font-mono">{c.login || "—"}</td>
                      <td className="text-muted-foreground px-3 py-3 font-mono text-xs">
                        {c.usuarioCodigo ? `u:${c.usuarioCodigo}` : "—"}
                        {c.terceroCodigo ? ` · t:${c.terceroCodigo}` : ""}
                      </td>
                      <td className="text-muted-foreground px-3 py-3 text-xs capitalize">
                        {c.origen}
                      </td>
                      <td className="text-muted-foreground px-3 py-3 text-xs">
                        {fechaHora(c.creadoEn)}
                      </td>
                      <td className="px-3 py-3">
                        {r ? <EstadoResultado r={r} /> : <span className="text-muted-foreground text-xs">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-card text-muted-foreground flex min-h-64 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-10 text-center text-sm">
          <UserCheck className="size-6" aria-hidden />
          <p className="text-foreground font-medium">
            {cargando ? "Cargando…" : "No hay candidatos"}
          </p>
          {!cargando && (
            <p>
              No se encontraron usuarios de conductor creados desde el HUB en{" "}
              <span className="font-mono text-xs">audit_logs</span>.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function EstadoResultado({ r }: { r: Resultado }) {
  const estilos = {
    Actualizado: {
      clases: "bg-secondary text-accent-foreground",
      icono: CircleCheck,
      texto: "Actualizado",
    },
    YaTrafico: {
      clases: "bg-muted text-muted-foreground",
      icono: UserCheck,
      texto: "Ya era TRAFICO",
    },
    NoEncontrado: {
      clases: "bg-construccion-bg text-construccion",
      icono: TriangleAlert,
      texto: "No encontrado",
    },
    Error: {
      clases: "bg-destructive/8 text-destructive",
      icono: CircleAlert,
      texto: "Error",
    },
  }[r.estado];
  const Icono = estilos.icono;
  return (
    <div className="space-y-1">
      <span
        className={cx(
          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
          estilos.clases,
        )}
      >
        <Icono className="size-3" aria-hidden />
        {estilos.texto}
      </span>
      {r.mensaje && (
        <p className="text-muted-foreground text-xs leading-snug">{r.mensaje}</p>
      )}
    </div>
  );
}
