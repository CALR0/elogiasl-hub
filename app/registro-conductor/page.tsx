import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import logo from "@/public/brand/elogia-logo.svg";
import { registroPublicoActivo } from "@/lib/usuarios-silogtran/registro-publico.ts";
import { FormularioRegistro } from "./formulario-registro";

export const metadata: Metadata = {
  title: "Registro de conductores",
  description:
    "Crea tu usuario de Silogtran para hacer el checklist preoperacional.",
  robots: { index: false, follow: false },
};

/**
 * Página pública (sin sesión) para que el conductor cree su usuario de
 * Silogtran con su documento. Ver lib/usuarios-silogtran/registro-publico.ts.
 */
export default function RegistroConductorPage() {
  if (!registroPublicoActivo()) notFound();
  return (
    <main className="bg-background flex min-h-dvh justify-center px-4 py-8 sm:py-14">
      <div className="w-full max-w-lg">
        <Image
          src={logo}
          alt="Elogia Soluciones Logísticas"
          priority
          className="mx-auto mb-8 h-auto w-40 dark:brightness-0 dark:invert"
        />
        <FormularioRegistro />
        <p className="text-muted-foreground mt-8 text-center text-xs">
          Elogia Soluciones Logísticas · ¿Dudas? Comunícate con tu coordinador.
        </p>
      </div>
    </main>
  );
}
