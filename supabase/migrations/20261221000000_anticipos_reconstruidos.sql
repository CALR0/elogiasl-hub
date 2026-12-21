-- Reconstruccion de anticipos de flota de tercero cuando Silogtran no genero
-- el payload en su Log de la Interfaz (incidente del 2026-12-21). Los campos
-- reales del payload a SAP se sacan de la pantalla del consolidado:
-- Financiero.Transferencia.Home_111 (fila ItemsTercero con tercero_documento,
-- ComegrCodigo, valor, reptra_numerodocumento y tipocomprobante).
--
-- Esta tabla es la llave de idempotencia: un mismo (planilla, xblnr, lifnr)
-- nunca se reenvia a SAP desde aqui dos veces. El UUID del payload se guarda
-- como `id` para auditoria cruzada contra AWS /logs.

create table if not exists public.anticipos_reconstruidos (
  id            uuid        primary key,
  planilla      text        not null,
  xblnr         text        not null,
  lifnr         text        not null,
  wrbtr         text        not null,
  budat         timestamptz not null,
  payload       jsonb       not null,
  respuesta     jsonb,
  http_status   int,
  estado        text        not null check (estado in ('enviado', 'simulado', 'error')),
  consolidado   text,
  tercero       text,
  creado_por    uuid        references public.perfiles(id) on delete set null,
  creado_por_email text,
  creado_en     timestamptz not null default now(),
  unique (planilla, xblnr, lifnr)
);

create index if not exists anticipos_reconstruidos_planilla_idx
  on public.anticipos_reconstruidos (planilla);
create index if not exists anticipos_reconstruidos_consolidado_idx
  on public.anticipos_reconstruidos (consolidado);

alter table public.anticipos_reconstruidos enable row level security;

-- Lectura: cualquiera con acceso al modulo (incluye superadmin).
create policy anticipos_reconstruidos_lectura
  on public.anticipos_reconstruidos for select
  using (public.tiene_acceso('financiero.transferencia.migracion-anticipo-sap'));

-- Escritura: solo el servidor (service role / admin client). Sin policy =
-- bloqueado para usuarios autenticados.

-- Reserva atomica: crea la fila con estado 'reservado' y devuelve el UUID; si
-- ya existe una fila para (planilla, xblnr, lifnr), devuelve NULL. El servidor
-- llama esto ANTES de enviar a AWS; si inserta, envia; si no, ya estaba
-- reconstruida y se omite. Idempotente contra carreras entre coordinadores.
create or replace function public.anticipos_reconstruidos_reservar(
  p_id          uuid,
  p_planilla    text,
  p_xblnr       text,
  p_lifnr       text,
  p_wrbtr       text,
  p_budat       timestamptz,
  p_payload     jsonb,
  p_consolidado text,
  p_tercero     text,
  p_creado_por  uuid,
  p_creado_por_email text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  insert into public.anticipos_reconstruidos(
    id, planilla, xblnr, lifnr, wrbtr, budat, payload,
    consolidado, tercero, estado, creado_por, creado_por_email
  )
  values (
    p_id, p_planilla, p_xblnr, p_lifnr, p_wrbtr, p_budat, p_payload,
    p_consolidado, p_tercero, 'error', p_creado_por, p_creado_por_email
  )
  on conflict (planilla, xblnr, lifnr) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

-- Confirma el resultado del envio a AWS. Solo actualiza la fila que el
-- servidor acaba de reservar (misma transaccion no es necesaria: la clave
-- unica garantiza que el id corresponde a una sola fila).
create or replace function public.anticipos_reconstruidos_cerrar(
  p_id          uuid,
  p_estado      text,
  p_http_status int,
  p_respuesta   jsonb
) returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.anticipos_reconstruidos
     set estado      = p_estado,
         http_status = p_http_status,
         respuesta   = p_respuesta
   where id = p_id;
$$;

revoke all on function public.anticipos_reconstruidos_reservar(
  uuid, text, text, text, text, timestamptz, jsonb, text, text, uuid, text
) from public, anon, authenticated;
revoke all on function public.anticipos_reconstruidos_cerrar(
  uuid, text, int, jsonb
) from public, anon, authenticated;
