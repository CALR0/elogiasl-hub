import { json } from "@/lib/api/guardia.ts";
import { conSilogtran } from "@/lib/silogtran/sesion-servicio.ts";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";

export const runtime = "nodejs";
// El primer arranque (o un token vencido) puede abrir el navegador del firewall.
export const maxDuration = 60;

/**
 * Entrega un token de AWS WAF vigente de Silogtran. Lo consume CADI para entrar
 * por cURL sin abrir navegador de su lado: pega estas cookies en la página de
 * login y sigue su flujo normal (usuario/clave/centro). El hub ya mantiene el
 * token fresco con su Chromium y lo renueva solo cuando se vence.
 *
 * Abierto por defecto, sin api-key. Para cerrarlo basta definir SILOG_WAF_SECRET
 * en el hub; ahí se exige ?k=<secreto>.
 */
export async function GET(req: Request) {
  const secreto = process.env.SILOG_WAF_SECRET;
  if (secreto && new URL(req.url).searchParams.get("k") !== secreto)
    return json({ error: "Solicitud no permitida." }, 403);

  try {
    const cookies = await conSilogtran(
      { id: "servicio-cadi", email: "servicio-cadi" },
      (cli) => cli.tokenWaf(),
    );
    // "cookie" viene listo para pegar tal cual en el header Cookie de cURL.
    return json({ cookies, cookie: cookies.map(([k, v]) => `${k}=${v}`).join("; ") });
  } catch (e) {
    if (!(e instanceof SilogtranError)) console.error("[silogtran/waf]", e);
    const error =
      e instanceof SilogtranError
        ? e.message
        : "No se pudo obtener el token del firewall.";
    return json({ error }, 502);
  }
}
