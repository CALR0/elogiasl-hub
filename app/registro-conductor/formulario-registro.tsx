"use client";

import { useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  IdCard,
  KeyRound,
  ClipboardCheck,
  LoaderCircle,
  RotateCcw,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import {
  Credenciales,
  DondeChecklist,
} from "@/components/usuarios-silogtran/piezas";
import type { ResultadoRegistro } from "@/lib/usuarios-silogtran/tipos";

const PASOS = [
  { icono: IdCard, texto: "Escribe tu número de documento." },
  { icono: KeyRound, texto: "Recibe tu usuario y contraseña." },
  { icono: ClipboardCheck, texto: "Haz tu checklist en la app o en la web." },
];

export function FormularioRegistro() {
  const [documento, setDocumento] = useState("");
  const [resultado, setResultado] = useState<ResultadoRegistro | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Solo si Silogtran no tiene su celular
  const [celular, setCelular] = useState("");
  const [errorCelular, setErrorCelular] = useState<string | null>(null);
  const pideCelular = resultado?.estado === "pide_celular";

  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    const doc = documento.replace(/\D/g, "");
    if (!/^\d{5,15}$/.test(doc)) {
      setError("Escribe tu número de documento, solo números.");
      return;
    }
    if (pideCelular && !/^3\d{9}$/.test(celular)) {
      setErrorCelular("Escribe tu celular de 10 dígitos (empieza por 3).");
      return;
    }
    setError(null);
    setErrorCelular(null);
    setEnviando(true);
    try {
      const res = await fetch("/api/publico/registro-conductor", {
        method: "POST",
        headers: { "content-type": "application/json", "x-portal": "1" },
        body: JSON.stringify({
          documento: doc,
          ...(pideCelular && { celular }),
        }),
      });
      const data = (await res
        .json()
        .catch(() => null)) as ResultadoRegistro | null;
      setResultado(
        data ?? {
          estado: "error",
          mensaje:
            "No pudimos completar tu registro en este momento. Intenta de nuevo en unos minutos.",
        },
      );
    } catch {
      setResultado({
        estado: "error",
        mensaje: "Revisa tu conexión a internet e inténtalo de nuevo.",
      });
    } finally {
      setEnviando(false);
    }
  }

  function reiniciar() {
    setResultado(null);
    setDocumento("");
    setCelular("");
  }

  if (resultado?.estado === "creado" || resultado?.estado === "existente")
    return (
      <section className="bg-card space-y-6 rounded-2xl border p-6 shadow-sm">
        {resultado.estado === "creado" ? (
          <Encabezado
            icono={<CircleCheck className="text-primary size-7" aria-hidden />}
            titulo={`¡Listo, ${resultado.nombre}! Ya tienes usuario`}
            texto="Guarda estos datos: los necesitas para entrar a la app y a la web."
          />
        ) : (
          <Encabezado
            icono={<UserCheck className="text-primary size-7" aria-hidden />}
            titulo={`${resultado.nombre}, ya tienes usuario`}
            texto="No hace falta registrarte de nuevo. Entra con este usuario y tu contraseña."
          />
        )}

        <Credenciales
          login={resultado.login}
          clave={resultado.estado === "creado" ? resultado.clave : undefined}
        />
        {resultado.estado === "existente" && (
          <p className="text-muted-foreground -mt-3 text-xs">
            ¿Olvidaste tu contraseña? Pídele a tu coordinador en Elogia que la
            restablezca.
          </p>
        )}

        <div className="border-t pt-5">
          <h2 className="mb-3 text-center text-base font-semibold">
            ¿Dónde hago el checklist?
          </h2>
          <DondeChecklist />
        </div>

        <Button
          type="button"
          variante="fantasma"
          onClick={reiniciar}
          className="w-full"
        >
          <RotateCcw className="size-4" aria-hidden />
          Registrar otro documento
        </Button>
      </section>
    );

  return (
    <section className="bg-card space-y-6 rounded-2xl border p-6 shadow-sm">
      <div className="space-y-2 text-center">
        <h1 className="text-accent-foreground text-2xl font-semibold tracking-tight">
          Registro de conductores
        </h1>
        <p className="text-muted-foreground text-sm">
          Crea tu usuario de Silogtran para hacer el checklist preoperacional.
        </p>
      </div>

      <ol className="space-y-2">
        {PASOS.map(({ icono: Icono, texto }, i) => (
          <li key={texto} className="flex items-center gap-3 text-sm">
            <span className="bg-secondary text-accent-foreground flex size-9 shrink-0 items-center justify-center rounded-full">
              <Icono className="size-4" aria-hidden />
            </span>
            <span>
              <span className="text-muted-foreground">{i + 1}. </span>
              {texto}
            </span>
          </li>
        ))}
      </ol>

      <form onSubmit={registrar} className="space-y-4">
        <Field
          id="documento"
          label="Número de documento"
          hint="Tu cédula, sin puntos ni espacios."
          error={error ?? undefined}
        >
          <Input
            id="documento"
            inputMode="numeric"
            autoComplete="off"
            value={documento}
            onChange={(e) => {
              setDocumento(e.target.value);
              // Otro documento: vuelve a empezar
              if (pideCelular) {
                setResultado(null);
                setCelular("");
              }
            }}
            placeholder="Ej.: 1070123456"
            className="h-12 text-base"
            disabled={enviando}
          />
        </Field>

        {pideCelular && (
          <div className="border-primary/25 bg-primary/5 space-y-3 rounded-xl border p-4">
            <p className="text-sm">
              <span className="font-semibold">Hola, {resultado.nombre}.</span>{" "}
              No tenemos tu celular registrado. Escríbelo para crear tu usuario.
            </p>
            <Field
              id="celular"
              label="Número de celular"
              hint="10 dígitos, sin espacios."
              error={errorCelular ?? undefined}
            >
              <Input
                id="celular"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                autoFocus
                value={celular}
                onChange={(e) =>
                  setCelular(e.target.value.replace(/\D/g, "").slice(0, 10))
                }
                placeholder="Ej.: 3001234567"
                className="h-12 text-base"
                disabled={enviando}
              />
            </Field>
          </div>
        )}

        {resultado && "mensaje" in resultado && (
          <p
            role="alert"
            className="border-destructive/30 bg-destructive/5 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {resultado.mensaje}
          </p>
        )}

        <Button
          type="submit"
          tamano="lg"
          disabled={enviando}
          className="w-full"
        >
          {enviando ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
          ) : (
            <UserPlus className="size-4" aria-hidden />
          )}
          {enviando ? "Creando tu usuario…" : "Crear mi usuario"}
        </Button>
        {enviando && (
          <p className="text-muted-foreground text-center text-xs">
            Esto puede tardar hasta un minuto. No cierres esta página.
          </p>
        )}
      </form>
    </section>
  );
}

function Encabezado({
  icono,
  titulo,
  texto,
}: {
  icono: React.ReactNode;
  titulo: string;
  texto: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <span className="bg-primary/10 flex size-14 items-center justify-center rounded-full">
        {icono}
      </span>
      <h1 className="text-xl font-semibold tracking-tight">{titulo}</h1>
      <p className="text-muted-foreground text-sm">{texto}</p>
    </div>
  );
}
