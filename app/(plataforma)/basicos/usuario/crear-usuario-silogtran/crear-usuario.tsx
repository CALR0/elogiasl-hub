"use client";

import { useState, useSyncExternalStore } from "react";
import {
  CircleAlert,
  CircleCheck,
  KeyRound,
  Link2,
  LoaderCircle,
  RefreshCcw,
  Search,
  TriangleAlert,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { useEstadoSesion } from "@/components/sesion/memoria-sesion";
import { Aviso } from "@/components/ui/aviso";
import { Button } from "@/components/ui/button";
import { Dialogo } from "@/components/ui/dialogo";
import { Field, Input } from "@/components/ui/field";
import {
  claveValidaCambio,
  generarClaveAleatoria,
  loginValido,
  type ResultadoCambioClave,
  type ResultadoCreacion,
  type VistaConductor,
} from "@/lib/usuarios-silogtran/tipos";
import {
  BotonCopiar,
  Credenciales,
} from "@/components/usuarios-silogtran/piezas";
import { Exito } from "./exito";

/** Inicio del aviso del servicio cuando falta el celular (se resuelve escribiéndolo). */
const AVISO_CELULAR = "El conductor no tiene un celular";

const CABECERAS = { "content-type": "application/json", "x-portal": "1" };

/** Valores fijos que lleva el usuario de un conductor. */
const FIJOS: [string, string][] = [
  ["Clave", "La clave por defecto"],
  ["Centro caja", "PRINCIPAL"],
  ["Área", "TRAFICO"],
  ["Ingreso certificado", "NO"],
  ["Restricción horario", "NO"],
  ["Centros de costo asignados", "PRINCIPAL"],
  ["Grupos asignados", "CONDUCTOR"],
];

async function pedir<T>(ruta: string, cuerpo: unknown): Promise<T> {
  const res = await fetch(ruta, {
    method: "POST",
    headers: CABECERAS,
    body: JSON.stringify(cuerpo),
  });
  if (res.status === 401) {
    const login = new URL("/login", window.location.origin);
    login.searchParams.set("next", window.location.pathname);
    window.location.assign(login.href);
    throw new Error("Tu sesión expiró.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !("estado" in data))
    throw new Error(data.error || "Error inesperado.");
  return data as T;
}

export function CrearUsuario() {
  const [documento, setDocumento] = useEstadoSesion(
    "usuarioSilog.documento",
    "",
  );
  const [vista, setVista] = useEstadoSesion<VistaConductor | null>(
    "usuarioSilog.vista",
    null,
  );
  const [login, setLogin] = useEstadoSesion("usuarioSilog.login", "");
  // Solo si Silogtran no tiene un celular de 10 dígitos
  const [celular, setCelular] = useEstadoSesion("usuarioSilog.celular", "");
  const [resultado, setResultado] = useEstadoSesion<ResultadoCreacion | null>(
    "usuarioSilog.resultado",
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<"buscar" | "crear" | null>(null);
  const [confirmar, setConfirmar] = useState(false);

  const doc = documento.replace(/\D/g, "");

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{5,15}$/.test(doc)) {
      setError("Escribe un número de documento válido (solo números).");
      return;
    }
    setError(null);
    setResultado(null);
    setVista(null);
    setOcupado("buscar");
    try {
      const v = await pedir<VistaConductor>(
        "/api/usuarios-silogtran/consultar",
        {
          documento: doc,
        },
      );
      setVista(v);
      setLogin(v.login ?? "");
      setCelular("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  async function crear() {
    if (!vista) return;
    setConfirmar(false);
    setError(null);
    setOcupado("crear");
    try {
      setResultado(
        await pedir<ResultadoCreacion>("/api/usuarios-silogtran/crear", {
          documento: vista.documento,
          login,
          ...(vista.pideCelular && { celular }),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  const loginOk = loginValido(login);
  const celularOk = /^3\d{9}$/.test(celular);
  // El faltante de celular se resuelve escribiéndolo aquí
  const bloqueos = (vista?.impedimentos ?? []).filter(
    (m) => !(vista?.pideCelular && m.startsWith(AVISO_CELULAR)),
  );
  const puedeCrear =
    !!vista &&
    !bloqueos.length &&
    (!vista.pideCelular || celularOk) &&
    loginOk &&
    resultado?.estado !== "creado";

  return (
    <div className="space-y-6">
      <EnlaceRegistro />
      <form
        onSubmit={buscar}
        className="bg-card flex flex-col gap-3 rounded-xl border p-5 sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <Field
            id="documento"
            label="Documento del conductor"
            hint="Debe existir como tercero Conductor en Silogtran."
          >
            <Input
              id="documento"
              inputMode="numeric"
              autoComplete="off"
              value={documento}
              onChange={(e) => setDocumento(e.target.value)}
              placeholder="1070973966"
            />
          </Field>
        </div>
        <Button type="submit" disabled={ocupado !== null} className="sm:mb-5">
          {ocupado === "buscar" ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
          ) : (
            <Search className="size-4" aria-hidden />
          )}
          {ocupado === "buscar" ? "Consultando Silogtran…" : "Buscar conductor"}
        </Button>
      </form>

      {error && <Aviso tipo="error">{error}</Aviso>}

      {vista && (
        <section className="bg-card space-y-5 rounded-xl border p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">{vista.nombre}</h2>
              <p className="text-muted-foreground text-sm">
                Documento {vista.documento} · Tercero {vista.terceroCodigo}
              </p>
            </div>
            {vista.usuarioExistente ? (
              <Estado tipo="aviso" texto="Ya tiene usuario" />
            ) : bloqueos.length ? (
              <Estado tipo="error" texto="No se puede crear" />
            ) : vista.pideCelular && !celularOk ? (
              <Estado tipo="aviso" texto="Falta el celular" />
            ) : (
              <Estado tipo="ok" texto="Listo para crear" />
            )}
          </div>

          {vista.usuarioExistente ? (
            <UsuarioExistente
              usuario={vista.usuarioExistente}
              documento={vista.documento}
            />
          ) : (
            <>
              {bloqueos.length > 0 && (
                <ul className="border-destructive/30 bg-destructive/5 text-destructive space-y-1 rounded-lg border px-3 py-2 text-sm">
                  {bloqueos.map((m) => (
                    <li key={m} className="flex items-start gap-2">
                      <CircleAlert
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden
                      />
                      {m}
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  id="login"
                  label="Login"
                  error={
                    login && !loginOk
                      ? "Solo minúsculas y números (3 a 20), empezando por una letra."
                      : undefined
                  }
                  hint={
                    vista.loginsOcupados.length
                      ? `Ya existen: ${vista.loginsOcupados.join(", ")}.`
                      : "Primera letra del nombre y primer apellido."
                  }
                >
                  <Input
                    id="login"
                    autoComplete="off"
                    value={login}
                    onChange={(e) =>
                      setLogin(e.target.value.toLowerCase().trim())
                    }
                    disabled={
                      !!vista.usuarioExistente || resultado?.estado === "creado"
                    }
                  />
                </Field>
                {vista.pideCelular && (
                  <Field
                    id="celular"
                    label="Usuario celular"
                    hint="Silogtran no tiene un celular de 10 dígitos para este conductor: escríbelo."
                    error={
                      celular && !celularOk
                        ? "10 dígitos, empezando por 3."
                        : undefined
                    }
                  >
                    <Input
                      id="celular"
                      inputMode="numeric"
                      autoComplete="off"
                      value={celular}
                      onChange={(e) =>
                        setCelular(
                          e.target.value.replace(/\D/g, "").slice(0, 10),
                        )
                      }
                      disabled={resultado?.estado === "creado"}
                    />
                  </Field>
                )}
                <dl className="grid content-start gap-2 text-sm">
                  <Dato etiqueta="Nombre" valor={vista.nombre} />
                  <Dato
                    etiqueta="Ciudad"
                    valor={
                      vista.ciudad
                        ? `${vista.ciudad.texto}${vista.ciudad.porDefecto ? " (por defecto)" : ""}`
                        : "Sin ciudad"
                    }
                  />
                  {!vista.pideCelular && (
                    <Dato etiqueta="Usuario celular" valor={vista.celular} />
                  )}
                  <Dato
                    etiqueta="Tercero"
                    valor={`${vista.terceroCodigo} · ${vista.nombre}`}
                  />
                </dl>
              </div>

              <details className="text-sm">
                <summary className="cursor-pointer font-medium">
                  Valores fijos del usuario
                </summary>
                <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  {FIJOS.map(([k, v]) => (
                    <Dato key={k} etiqueta={k} valor={v} />
                  ))}
                </dl>
              </details>

              {resultado?.estado === "creado" && <Exito r={resultado} />}
              {resultado && resultado.estado !== "creado" && (
                <Aviso tipo="error">
                  {resultado.mensaje}
                  {resultado.estado === "error" &&
                    resultado.detalles
                      ?.filter((d) => d !== resultado.mensaje)
                      .map((d) => (
                        <span key={d} className="mt-1 block text-xs">
                          {d}
                        </span>
                      ))}
                </Aviso>
              )}

              {resultado?.estado !== "creado" && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    onClick={() => setConfirmar(true)}
                    disabled={!puedeCrear || ocupado !== null}
                  >
                    {ocupado === "crear" ? (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden
                      />
                    ) : (
                      <UserPlus className="size-4" aria-hidden />
                    )}
                    {ocupado === "crear"
                      ? "Creando en Silogtran…"
                      : "Crear usuario"}
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      <Dialogo
        abierto={confirmar}
        onCerrar={() => setConfirmar(false)}
        titulo="¿Crear el usuario en Silogtran?"
        ancho="sm"
      >
        <p className="text-sm">
          Se creará el usuario <strong className="font-mono">{login}</strong>{" "}
          para <strong>{vista?.nombre}</strong>. Esta acción no se puede
          deshacer desde aquí.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variante="secundario" onClick={() => setConfirmar(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void crear()}>
            <UserPlus className="size-4" aria-hidden />
            Crear usuario
          </Button>
        </div>
      </Dialogo>
    </div>
  );
}

/** Enlace público para que el conductor se registre solo (/registro-conductor). */
function EnlaceRegistro() {
  // El origen solo existe en el navegador; en el servidor va la ruta relativa
  const origen = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const url = `${origen}/registro-conductor`;
  return (
    <div className="bg-card flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm">
      <Link2 className="text-primary size-4 shrink-0" aria-hidden />
      <span className="text-muted-foreground">
        Enlace para que el conductor se registre solo:
      </span>
      <a
        href="/registro-conductor"
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary min-w-0 flex-1 font-mono text-xs break-all hover:underline"
      >
        {url}
      </a>
      <BotonCopiar texto={url} etiqueta="Copiar enlace de registro" />
    </div>
  );
}

/** El conductor ya tiene usuario: se muestra cuál y se puede cambiar su clave. */
function UsuarioExistente({
  usuario,
  documento,
}: {
  usuario: { codigo: string; login: string };
  documento: string;
}) {
  if (!usuario.codigo)
    return (
      <Aviso tipo="error">
        Este conductor tiene varios usuarios en Silogtran. Revísalos en Básicos
        › Usuario.
      </Aviso>
    );
  return (
    <div className="space-y-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
      <div className="flex items-start gap-3">
        <UserCheck
          className="mt-0.5 size-5 shrink-0 text-amber-700"
          aria-hidden
        />
        <div>
          <p className="text-sm font-semibold">
            Este conductor ya tiene usuario en Silogtran
          </p>
          <p className="text-muted-foreground text-sm">
            No se creará otro. Si olvidó la contraseña, cámbiala aquí abajo.
          </p>
        </div>
      </div>
      <dl className="bg-card divide-y rounded-lg border text-sm">
        <div className="flex items-center gap-3 px-3 py-1.5">
          <dt className="text-muted-foreground w-24 shrink-0">Usuario</dt>
          <dd className="min-w-0 flex-1 font-mono break-all">
            {usuario.login}
          </dd>
          <BotonCopiar texto={usuario.login} etiqueta="Copiar usuario" />
        </div>
        <div className="flex items-center gap-3 px-3 py-2.5">
          <dt className="text-muted-foreground w-24 shrink-0">ID</dt>
          <dd className="min-w-0 flex-1 font-mono">{usuario.codigo}</dd>
        </div>
      </dl>
      <CambiarClave documento={documento} login={usuario.login} />
    </div>
  );
}

/**
 * Cambia la clave del usuario existente en Silogtran (clave y repetir clave,
 * motivo "Actualizacion contraseña"): la por defecto u otra escrita aquí.
 */
function CambiarClave({
  documento,
  login,
}: {
  documento: string;
  login: string;
}) {
  const [modo, setModo] = useState<"aleatoria" | "personalizada">("aleatoria");
  const [claveAleatoria, setClaveAleatoria] = useState(() =>
    generarClaveAleatoria(),
  );
  const [clavePersonal, setClavePersonal] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] =
    useEstadoSesion<ResultadoCambioClave | null>(
      `usuarioSilog.cambioClave.${documento}`,
      null,
    );

  const claveFinal =
    modo === "aleatoria" ? claveAleatoria : clavePersonal;
  const claveOk = claveValidaCambio(claveFinal);

  async function cambiar() {
    setConfirmar(false);
    setEnviando(true);
    try {
      setResultado(
        await pedir<ResultadoCambioClave>(
          "/api/usuarios-silogtran/cambiar-clave",
          { documento, clave: claveFinal },
        ),
      );
    } catch (e) {
      setResultado({ estado: "error", mensaje: (e as Error).message });
    } finally {
      setEnviando(false);
    }
  }

  function regenerar() {
    setClaveAleatoria(generarClaveAleatoria());
  }

  if (resultado?.estado === "cambiada")
    return (
      <div className="border-primary/25 bg-card space-y-3 rounded-lg border p-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <CircleCheck className="text-primary size-4" aria-hidden />
          Contraseña actualizada
        </p>
        <Credenciales login={resultado.login} clave={resultado.clave} />
        <p className="text-muted-foreground text-sm">
          Estado:{" "}
          <span className="text-foreground font-medium">
            {resultado.estadoUsuario || "—"}
          </span>
          {resultado.estadoAnterior &&
            resultado.estadoAnterior !== resultado.estadoUsuario &&
            ` (estaba ${resultado.estadoAnterior})`}
        </p>
        {resultado.aviso && <Aviso tipo="error">{resultado.aviso}</Aviso>}
      </div>
    );

  return (
    <div className="bg-card space-y-3 rounded-lg border p-3">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <KeyRound className="size-4" aria-hidden />
        Cambiar contraseña
      </p>
      <div className="flex flex-wrap gap-4 text-sm" role="radiogroup">
        {(
          [
            ["aleatoria", "Generar aleatoria"],
            ["personalizada", "Personalizada"],
          ] as const
        ).map(([valor, texto]) => (
          <label key={valor} className="flex items-center gap-2">
            <input
              type="radio"
              name="modo-clave"
              checked={modo === valor}
              onChange={() => setModo(valor)}
              disabled={enviando}
              className="accent-primary"
            />
            {texto}
          </label>
        ))}
      </div>
      {modo === "aleatoria" ? (
        <Field
          id="clave-aleatoria"
          label="Nueva contraseña (aleatoria)"
          hint="Se genera automáticamente cumpliendo la política de Silogtran. Pulsa Regenerar si quieres otra antes de grabar."
        >
          <div className="flex gap-2">
            <Input
              id="clave-aleatoria"
              value={claveAleatoria}
              readOnly
              className="font-mono"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              type="button"
              variante="secundario"
              onClick={regenerar}
              disabled={enviando}
              title="Regenerar"
              aria-label="Regenerar"
            >
              <RefreshCcw className="size-4" aria-hidden />
            </Button>
          </div>
        </Field>
      ) : (
        <Field
          id="clave-nueva"
          label="Nueva contraseña"
          hint="Mínimo 10, con número, mayúscula, minúscula y un símbolo (ej.: *, ., #)."
          error={
            clavePersonal && !claveValidaCambio(clavePersonal)
              ? "Mínimo 10, con número, mayúscula, minúscula y un símbolo."
              : undefined
          }
        >
          <Input
            id="clave-nueva"
            autoComplete="off"
            value={clavePersonal}
            onChange={(e) => setClavePersonal(e.target.value.trim())}
            disabled={enviando}
          />
        </Field>
      )}
      {resultado?.estado === "error" && (
        <Aviso tipo="error">
          {resultado.mensaje}
          {resultado.detalles?.map((d) => (
            <span key={d} className="mt-1 block text-xs">
              {d}
            </span>
          ))}
        </Aviso>
      )}
      <Button
        type="button"
        variante="secundario"
        onClick={() => setConfirmar(true)}
        disabled={!claveOk || enviando}
      >
        {enviando ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
        ) : (
          <KeyRound className="size-4" aria-hidden />
        )}
        {enviando ? "Cambiando en Silogtran…" : "Cambiar contraseña"}
      </Button>

      <Dialogo
        abierto={confirmar}
        onCerrar={() => setConfirmar(false)}
        titulo="¿Cambiar la contraseña?"
        ancho="sm"
      >
        <p className="text-sm">
          Se cambiará la contraseña del usuario{" "}
          <strong className="font-mono">{login}</strong> en Silogtran
          {modo === "aleatoria"
            ? " por la que se generó aleatoriamente"
            : ""}. La anterior dejará de funcionar.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variante="secundario" onClick={() => setConfirmar(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void cambiar()}>
            <KeyRound className="size-4" aria-hidden />
            Cambiar contraseña
          </Button>
        </div>
      </Dialogo>
    </div>
  );
}

function Dato({
  etiqueta,
  valor,
  error,
}: {
  etiqueta: string;
  valor: string;
  error?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted-foreground w-36 shrink-0">{etiqueta}</dt>
      <dd
        className={
          error
            ? "text-destructive flex min-w-0 items-center gap-1 break-words"
            : "min-w-0 break-words"
        }
      >
        {error && <CircleAlert className="size-3.5 shrink-0" aria-hidden />}
        {valor}
      </dd>
    </div>
  );
}

function Estado({
  tipo,
  texto,
}: {
  tipo: "ok" | "aviso" | "error";
  texto: string;
}) {
  const Icono =
    tipo === "ok"
      ? CircleCheck
      : tipo === "aviso"
        ? TriangleAlert
        : CircleAlert;
  const clase =
    tipo === "ok"
      ? "border-primary/25 bg-primary/5 text-primary"
      : tipo === "aviso"
        ? "border-amber-500/30 bg-amber-500/5 text-amber-700"
        : "border-destructive/30 bg-destructive/5 text-destructive";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${clase}`}
    >
      <Icono className="size-3.5" aria-hidden />
      {texto}
    </span>
  );
}
