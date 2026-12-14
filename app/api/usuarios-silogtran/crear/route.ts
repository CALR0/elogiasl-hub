import { registrarAuditoria } from "@/lib/auditoria";
import { autorizar, cuerpoJson, json } from "@/lib/api/guardia.ts";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";
import { loginValido } from "@/lib/usuarios-silogtran/datos.ts";
import {
  excedeLimiteCoordinador,
  MENSAJE_LIMITE_COORDINADOR,
} from "@/lib/usuarios-silogtran/limite.ts";
import {
  crearUsuario,
  normalizarDocumento,
} from "@/lib/usuarios-silogtran/servicio.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODULO = "basicos.usuario.crear-usuario-silogtran";

/**
 * Crea en Silogtran el usuario del conductor (irreversible; la pantalla pide
 * confirmación). Deja un único evento en Auditoría, nunca con la clave.
 */
export async function POST(req: Request) {
  const usuario = await autorizar(req, MODULO, "Crear usuario Silogtran");
  if (usuario instanceof Response) return usuario;

  const cuerpo = await cuerpoJson(req);
  const documento = normalizarDocumento(cuerpo?.documento);
  const login = String(cuerpo?.login ?? "")
    .trim()
    .toLowerCase();
  if (!/^\d{5,15}$/.test(documento))
    return json({ error: "Número de documento no válido." }, 400);
  if (!loginValido(login))
    return json(
      {
        error:
          "Login no válido: solo minúsculas y números, de 3 a 20, empezando por una letra.",
      },
      400,
    );
  // Solo se usa si el Celular1 de Silogtran no tiene 10 dígitos
  const celular = String(cuerpo?.celular ?? "").replace(/\D/g, "");
  if (celular && !/^3\d{9}$/.test(celular))
    return json(
      { error: "Celular no válido: 10 dígitos, empezando por 3." },
      400,
    );

  const base = {
    actorId: usuario.id,
    actorEmail: usuario.email,
    modulo: MODULO,
    accion: "usuario_silogtran.crear",
    entidad: "tercero",
    entidadId: documento,
  };

  // Rate limit por cuenta HUB: protege contra refresh descontrolado o uso en
  // paralelo accidental de varios coordinadores desde la misma cuenta. No
  // afecta el uso normal (un coordinador rara vez crea 20 usuarios en 5 min).
  if (await excedeLimiteCoordinador(usuario.id, "usuario_silogtran.crear")) {
    await registrarAuditoria({
      ...base,
      resultado: "denegado",
      detalle: { estado: "limite", login },
    });
    return json(
      { estado: "error", mensaje: MENSAJE_LIMITE_COORDINADOR },
      429,
    );
  }

  try {
    const { resultado: r, vista } = await crearUsuario(
      { id: usuario.id, email: usuario.email },
      documento,
      login,
      celular || undefined,
    );
    await registrarAuditoria({
      ...base,
      resultado: r.estado === "creado" ? "ok" : "error",
      detalle: {
        estado: r.estado,
        mensaje: r.mensaje,
        login,
        ...(r.estado !== "error" && { usuario_codigo: r.usuarioCodigo }),
        ...(r.estado === "error" &&
          r.detalles?.length && { detalles: r.detalles }),
        ...(vista && {
          tercero_codigo: vista.terceroCodigo,
          nombre: vista.nombre,
          ciudad: vista.ciudad?.texto ?? null,
          ciudad_por_defecto: vista.ciudad?.porDefecto ?? null,
          celular: vista.celular,
          area: "SOLO CONSULTA",
          centro_caja: "PRINCIPAL",
          centro_costo: "PRINCIPAL",
          grupo: "CONDUCTOR",
        }),
      },
    });
    return json(r);
  } catch (e) {
    const mensaje =
      e instanceof SilogtranError
        ? e.message
        : "No fue posible conectar con Silogtran.";
    if (!(e instanceof SilogtranError))
      console.error("[usuarios-silogtran/crear]", e);
    await registrarAuditoria({
      ...base,
      resultado: "error",
      detalle: { mensaje, login },
    });
    return json(
      {
        estado: "error",
        mensaje: `${mensaje} Revisa en Silogtran si el usuario quedó creado antes de reintentar.`,
      },
      502,
    );
  }
}
