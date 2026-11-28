import { registrarAuditoria } from "@/lib/auditoria";
import { autorizar, cuerpoJson, json } from "@/lib/api/guardia.ts";
import { SilogtranError } from "@/lib/silogtran/cliente.ts";
import {
  consultarConductor,
  normalizarDocumento,
} from "@/lib/usuarios-silogtran/servicio.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODULO = "basicos.usuario.crear-usuario-silogtran";

/**
 * Busca el conductor por documento y arma lo que se grabaría en Silogtran
 * (login, ciudad, celular…). Solo consulta: no crea nada.
 */
export async function POST(req: Request) {
  const usuario = await autorizar(req, MODULO, "Crear usuario Silogtran");
  if (usuario instanceof Response) return usuario;

  const documento = normalizarDocumento((await cuerpoJson(req))?.documento);
  if (!/^\d{5,15}$/.test(documento))
    return json({ error: "Número de documento no válido." }, 400);

  const base = {
    actorId: usuario.id,
    actorEmail: usuario.email,
    modulo: MODULO,
    accion: "usuario_silogtran.consultar",
    entidad: "tercero",
    entidadId: documento,
  };
  try {
    const vista = await consultarConductor(
      { id: usuario.id, email: usuario.email },
      documento,
    );
    await registrarAuditoria({
      ...base,
      resultado: "ok",
      detalle: {
        tercero_codigo: vista.terceroCodigo,
        nombre: vista.nombre,
        login_propuesto: vista.login,
        logins_ocupados: vista.loginsOcupados,
        usuario_existente: vista.usuarioExistente,
        ciudad: vista.ciudad?.texto ?? null,
        ciudad_por_defecto: vista.ciudad?.porDefecto ?? null,
        impedimentos: vista.impedimentos,
      },
    });
    return json(vista);
  } catch (e) {
    const mensaje =
      e instanceof SilogtranError
        ? e.message
        : "No fue posible consultar Silogtran.";
    if (!(e instanceof SilogtranError))
      console.error("[usuarios-silogtran/consultar]", e);
    await registrarAuditoria({
      ...base,
      resultado: "error",
      detalle: { mensaje },
    });
    return json({ error: mensaje }, 502);
  }
}
