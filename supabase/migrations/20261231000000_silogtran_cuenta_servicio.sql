-- ════════════════════════════════════════════════════════════════════════════
-- Portal Elogia — Cuenta de servicio de Silogtran parametrizable · 2026-12-31
--
-- Se aplica DESPUÉS de las migraciones anteriores (pegar en el SQL Editor).
--
-- 1. Vuelve a crear la fila única de public.silogtran_sesion si se borró
--    (sin ella todo lo de Silogtran falla con "No se pudo leer la sesión").
-- 2. Guarda aquí el usuario y la clave de la cuenta de servicio (la clave
--    SELLADA por el servidor con SESSION_SECRET, nunca en claro), para
--    cambiarlas desde Configuración › Cuenta Silogtran sin tocar el .env ni
--    redesplegar. Si no hay nada guardado se usan SILOG_USUARIO / SILOG_CLAVE.
-- 3. silog_reiniciar_sesion(): borra la sesión guardada y quita la pausa para
--    volver a iniciar sesión. Conserva el historial de inicios: los topes por
--    hora y por día siguen protegiendo la cuenta contra un bloqueo.
-- 4. Funcionalidad nueva en el árbol: configuracion.silogtran.
-- ════════════════════════════════════════════════════════════════════════════

insert into public.silogtran_sesion (id) values (1) on conflict (id) do nothing;

alter table public.silogtran_sesion
  add column if not exists cuenta_usuario        text,
  add column if not exists cuenta_clave          text,         -- sellada AES-256-GCM (nunca en claro)
  add column if not exists cuenta_actualizada_at timestamptz,
  add column if not exists cuenta_actualizada_por text;        -- correo de quien la cambió

grant insert on public.silogtran_sesion to service_role;

/** Si alguien borra la fila, reservar el login la vuelve a crear. */
create or replace function public.silog_reservar_login(
  p_max_hora int,
  p_max_dia int,
  p_duracion_seg int default 120
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.silogtran_sesion;
  v_recientes timestamptz[];
begin
  insert into public.silogtran_sesion (id) values (1) on conflict (id) do nothing;
  select * into r from public.silogtran_sesion where id = 1 for update;

  if r.pausa_hasta is not null and r.pausa_hasta > now() then
    return 'pausa';
  end if;
  if r.login_en_curso_hasta is not null and r.login_en_curso_hasta > now() then
    return 'en_curso';
  end if;

  v_recientes := array(select t from unnest(r.logins) t where t > now() - interval '24 hours');

  if (select count(*) from unnest(v_recientes) t where t > now() - interval '1 hour') >= p_max_hora
     or cardinality(v_recientes) >= p_max_dia then
    update public.silogtran_sesion
    set pausa_hasta = now() + interval '30 minutes',
        ultimo_error = 'Demasiados inicios de sesión seguidos: posible uso simultáneo de la cuenta de servicio.',
        logins = v_recientes
    where id = 1;
    return 'pausa';
  end if;

  update public.silogtran_sesion
  set login_en_curso_hasta = now() + make_interval(secs => p_duracion_seg),
      logins = array_append(v_recientes, now())
  where id = 1;
  return 'ok';
end;
$$;

/**
 * Olvida la sesión guardada y quita la pausa / fallos para que el siguiente
 * uso (o el botón "Reconectar") inicie sesión de nuevo. No borra `logins`.
 */
create function public.silog_reiniciar_sesion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.silogtran_sesion (id) values (1) on conflict (id) do nothing;
  update public.silogtran_sesion
  set cookies = null, actualizado_at = null, login_en_curso_hasta = null,
      fallos_seguidos = 0, pausa_hasta = null, ultimo_error = null
  where id = 1;
end;
$$;

revoke all on function public.silog_reiniciar_sesion() from public, anon, authenticated;
grant execute on function public.silog_reiniciar_sesion() to service_role;

insert into public.modulos (clave, padre, nombre, orden) values
  ('configuracion.silogtran', 'configuracion', 'Cuenta Silogtran', 3)
on conflict (clave) do nothing;
