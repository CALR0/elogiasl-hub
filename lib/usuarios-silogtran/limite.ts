import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/*
 * Rate limit suave para las operaciones de escritura en Silogtran disparadas
 * desde el módulo del coordinador. Previene que varios coordinadores (o uno
 * con un refresh descontrolado) saturen la cola de Silogtran accidentalmente.
 *
 * Es una medida defensiva: en condiciones normales, un coordinador no crea ni
 * cambia claves 20 veces en 5 min. El límite se cuenta por `actor_id` del
 * audit log y cubre todos los coordinadores que compartan la misma cuenta HUB.
 */

const MAX_OPS_POR_VENTANA = 20;
const VENTANA_MIN = 5;

/**
 * ¿La cuenta HUB (`actorId`) superó el cupo de `accion` en los últimos N min?
 * Solo cuenta operaciones exitosas: así una ráfaga de errores no amplifica el
 * bloqueo. Si la consulta a `audit_logs` falla, deja pasar (fail-open) para no
 * romper el flujo por un fallo de infraestructura.
 */
export async function excedeLimiteCoordinador(
  actorId: string,
  accion: string,
): Promise<boolean> {
  const desde = new Date(Date.now() - VENTANA_MIN * 60_000).toISOString();
  const { count, error } = await createAdminClient()
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("accion", accion)
    .eq("actor_id", actorId)
    .eq("resultado", "ok")
    .gte("created_at", desde);
  if (error) {
    console.error("[usuarios-silogtran/limite]", error.message);
    return false;
  }
  return (count ?? 0) >= MAX_OPS_POR_VENTANA;
}

export const MENSAJE_LIMITE_COORDINADOR =
  `Esta cuenta ya hizo muchas operaciones seguidas en los últimos ${VENTANA_MIN} minutos. ` +
  "Espera un momento y vuelve a intentarlo.";
