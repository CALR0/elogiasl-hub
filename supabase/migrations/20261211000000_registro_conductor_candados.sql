-- Endurecimiento del registro público del conductor y consultas de límite:
--  1. Candado por documento para que dos solicitudes con el MISMO documento no
--     se procesen a la vez (evita doble submit y carreras de login).
--  2. Índices en audit_logs para que excedeLimite(ip) y excedeLimite(hora)
--     sean O(log n) aún cuando la tabla crezca.

-- ─── 1. Candado por documento ────────────────────────────────────────────────

create table if not exists public.silog_candado_documento (
  documento    text        primary key,
  locked_until timestamptz not null
);

alter table public.silog_candado_documento enable row level security;
-- Sin policies: solo accesible por funciones SECURITY DEFINER o la admin
-- client (service role). Nadie lo lee ni escribe por la API.

-- Toma el candado del documento por p_timeout_sec. Devuelve true si lo tomó
-- (no existía o estaba expirado) y false si otro proceso lo tiene vigente.
-- Idempotente y atómico.
create or replace function public.silog_doc_tomar(
  p_documento   text,
  p_timeout_sec int
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n int;
begin
  insert into public.silog_candado_documento(documento, locked_until)
  values (p_documento, now() + make_interval(secs => p_timeout_sec))
  on conflict (documento) do nothing;

  get diagnostics n = row_count;
  if n = 1 then return true; end if;

  -- Ya existía: solo roba si el anterior expiró
  update public.silog_candado_documento
     set locked_until = now() + make_interval(secs => p_timeout_sec)
   where documento = p_documento
     and locked_until < now();

  get diagnostics n = row_count;
  return n = 1;
end;
$$;

create or replace function public.silog_doc_liberar(
  p_documento text
) returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.silog_candado_documento where documento = p_documento;
$$;

-- Limpia candados expirados hace más de una hora (en caso de que algún
-- proceso haya caído sin liberarlos).
create or replace function public.silog_doc_limpiar()
returns int
language sql
security definer
set search_path = public, pg_temp
as $$
  with borrados as (
    delete from public.silog_candado_documento
     where locked_until < now() - interval '1 hour'
    returning 1
  )
  select count(*)::int from borrados;
$$;

revoke all on function public.silog_doc_tomar(text, int) from public, anon, authenticated;
revoke all on function public.silog_doc_liberar(text) from public, anon, authenticated;
revoke all on function public.silog_doc_limpiar() from public, anon, authenticated;

-- ─── 2. Índices para excedeLimite (registro público) ─────────────────────────

-- excedeLimite filtra `accion = 'conductor.registro'` + rango de tiempo + ip
-- opcional. El índice compuesto cubre ambas variantes del COUNT.
create index if not exists audit_logs_accion_created_idx
  on public.audit_logs (accion, created_at desc);

create index if not exists audit_logs_accion_ip_created_idx
  on public.audit_logs (accion, ip, created_at desc)
  where ip is not null;
