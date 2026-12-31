"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  CircleCheck,
  CirclePause,
  CircleSlash,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { Aviso } from "@/components/ui/aviso";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useEstadoSesion } from "@/components/sesion/memoria-sesion";
import type { EstadoCuentaServicio } from "@/lib/silogtran/sesion-servicio";
import { fechaHora } from "@/lib/utils";
import {
  guardarCuenta,
  reconectarAhora,
  volverAlEntorno,
  type ResultadoCuenta,
} from "./acciones";

const ORIGEN = {
  plataforma: "Guardada en la plataforma",
  entorno: "Variables de entorno (.env / Vercel)",
  ninguna: "Sin configurar",
} as const;

function EstadoSesion({ e }: { e: EstadoCuentaServicio }) {
  const [Icono, texto, clase] = e.pausaHasta
    ? [
        CirclePause,
        `En pausa hasta ${fechaHora(e.pausaHasta)}`,
        "text-destructive",
      ]
    : e.sesionActiva
      ? [CircleCheck, "Sesión activa", "text-primary"]
      : [
          CircleSlash,
          "Sin sesión: se iniciará en la próxima consulta",
          "text-muted-foreground",
        ];
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${clase}`}>
      <Icono className="size-4" aria-hidden />
      {texto}
    </span>
  );
}

export function CuentaSilogtran({
  estado: e,
  error,
}: {
  estado: EstadoCuentaServicio | null;
  error: string;
}) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [usuario, setUsuario] = useEstadoSesion(
    "cuenta-silogtran.usuario",
    e?.usuario ?? "",
  );
  // La clave NO va a la memoria de sesión: se borra al salir de la pantalla
  const [clave, setClave] = useState("");
  const [resultado, setResultado] = useState<ResultadoCuenta | null>(null);

  const ejecutar = (fn: () => Promise<ResultadoCuenta>) =>
    iniciar(async () => {
      setResultado(null);
      const r = await fn();
      setResultado(r);
      if (r.ok) setClave("");
      router.refresh();
    });

  if (!e)
    return (
      <Aviso tipo="error">
        {error} Si se borró la fila de silogtran_sesion, aplica la migración
        20261231000000_silogtran_cuenta_servicio: la vuelve a crear.
      </Aviso>
    );

  const pideClave = e.origen !== "plataforma" || usuario.trim() !== e.usuario;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="bg-card space-y-4 rounded-xl border p-5">
        <h2 className="text-base font-semibold">Estado</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Usuario</dt>
          <dd className="font-mono">{e.usuario ?? "—"}</dd>
          <dt className="text-muted-foreground">Origen</dt>
          <dd>{ORIGEN[e.origen]}</dd>
          {e.cuentaActualizadaAt && (
            <>
              <dt className="text-muted-foreground">Cambiada</dt>
              <dd>
                {fechaHora(e.cuentaActualizadaAt)}
                {e.cuentaActualizadaPor && ` · ${e.cuentaActualizadaPor}`}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Sesión</dt>
          <dd>
            <EstadoSesion e={e} />
          </dd>
          {e.sesionActualizadaAt && (
            <>
              <dt className="text-muted-foreground">Último uso</dt>
              <dd>{fechaHora(e.sesionActualizadaAt)}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Inicios de sesión</dt>
          <dd>
            {e.loginsHora}/{e.maxHora} en la última hora · {e.loginsDia}/
            {e.maxDia} en 24 h
          </dd>
        </dl>

        {e.claveIlegible && (
          <Aviso tipo="error">
            Hay una clave guardada que no se puede leer (cambió SESSION_SECRET).
            Vuelve a escribirla.
          </Aviso>
        )}
        {e.ultimoError && (
          <p className="text-destructive flex gap-1.5 text-sm">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Último error
              {e.fallosSeguidos > 1 && ` (${e.fallosSeguidos} seguidos)`}:{" "}
              {e.ultimoError}
            </span>
          </p>
        )}

        <div className="space-y-2 border-t pt-4">
          <Button
            type="button"
            variante="secundario"
            disabled={pendiente || e.origen === "ninguna"}
            onClick={() => ejecutar(reconectarAhora)}
          >
            {pendiente ? (
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="size-4" aria-hidden />
            )}
            Reconectar ahora
          </Button>
          <p className="text-muted-foreground text-xs">
            Olvida la sesión guardada, quita la pausa e inicia sesión de nuevo.
            Los topes por hora y por día se mantienen para que Silogtran no
            bloquee la cuenta.
          </p>
        </div>
      </section>

      <form
        className="bg-card space-y-4 rounded-xl border p-5"
        onSubmit={(ev) => {
          ev.preventDefault();
          ejecutar(() => guardarCuenta({ usuario, clave, reconectar: true }));
        }}
      >
        <div>
          <h2 className="text-base font-semibold">Cambiar la cuenta</h2>
          <p className="text-muted-foreground text-sm">
            Cuando cambies la clave en Silogtran, escríbela aquí. Queda cifrada
            y reemplaza a la del entorno.
          </p>
        </div>
        <Field id="silog-usuario" label="Usuario de Silogtran">
          <Input
            id="silog-usuario"
            value={usuario}
            onChange={(ev) => setUsuario(ev.target.value)}
            autoComplete="off"
            required
          />
        </Field>
        <Field
          id="silog-clave"
          label="Clave"
          hint={
            pideClave
              ? "La clave actual de esta cuenta en Silogtran."
              : "Déjala vacía para conservar la clave guardada."
          }
        >
          <Input
            id="silog-clave"
            type="password"
            value={clave}
            onChange={(ev) => setClave(ev.target.value)}
            autoComplete="new-password"
            required={pideClave}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pendiente}>
            {pendiente && (
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
            )}
            Guardar y reconectar
          </Button>
          {e.origen === "plataforma" && (
            <Button
              type="button"
              variante="fantasma"
              disabled={pendiente}
              onClick={() => {
                if (
                  confirm(
                    "¿Borrar la cuenta guardada y volver a usar SILOG_USUARIO / SILOG_CLAVE del entorno?",
                  )
                )
                  ejecutar(volverAlEntorno);
              }}
            >
              Usar la del entorno
            </Button>
          )}
        </div>
      </form>

      {resultado && (
        <Aviso tipo={resultado.ok ? "ok" : "error"} className="lg:col-span-2">
          {resultado.ok ? resultado.mensaje : resultado.error}
        </Aviso>
      )}
    </div>
  );
}
