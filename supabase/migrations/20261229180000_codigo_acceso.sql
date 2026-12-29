-- Código de acceso: además de la contraseña, cada usuario tiene su código.
-- Hasta que no lo escribe, la API no le devuelve ni un dato (se activa en
-- 20261229190000_codigo_acceso_activar.sql, cuando la app ya sabe pedirlo).
-- El código se guarda cifrado (bcrypt): no lo puede leer nadie.
begin;

create schema if not exists acceso;
revoke all on schema acceso from public, anon, authenticated;

create table if not exists acceso.codigos (
  user_id uuid primary key references auth.users(id) on delete cascade,
  hash text not null,
  intentos integer not null default 0,
  bloqueado_hasta timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists acceso.sesiones (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  caduca timestamptz not null
);
create index if not exists sesiones_user on acceso.sesiones(user_id);
alter table acceso.codigos enable row level security;
alter table acceso.sesiones enable row level security;
revoke all on all tables in schema acceso from public, anon, authenticated;

-- ¿Esta sesión ya ha puesto el código?
create or replace function public.codigo_abierto() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from acceso.sesiones s
    where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and s.user_id = auth.uid() and s.caduca > now());
$$;

-- Interna: deja abierta la sesión actual 12 horas.
create or replace function acceso.abrir_sesion() returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_fin timestamptz := now() + interval '12 hours'; v_sesion uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  if auth.uid() is null or v_sesion is null then raise exception 'Inicia sesión.'; end if;
  delete from acceso.sesiones where caduca < now();
  insert into acceso.sesiones(session_id, user_id, caduca) values (v_sesion, auth.uid(), v_fin)
    on conflict (session_id) do update set user_id = excluded.user_id, caduca = excluded.caduca;
  return v_fin;
end $$;

create or replace function acceso.valido(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p ~ '^[0-9]{4,8}$' and p !~ '^(.)\1+$' and p not in ('1234','12345','123456','1234567','12345678','4321'), false);
$$;

create or replace function public.codigo_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c acceso.codigos;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  select * into c from acceso.codigos where user_id = auth.uid();
  if not found then return jsonb_build_object('estado', 'crear'); end if;
  if public.codigo_abierto() then
    return jsonb_build_object('estado', 'abierto', 'caduca', (select caduca from acceso.sesiones where session_id = (auth.jwt() ->> 'session_id')::uuid));
  end if;
  return jsonb_build_object('estado', 'pedir', 'espera', greatest(0, ceil(extract(epoch from coalesce(c.bloqueado_hasta, now()) - now())))::int);
end $$;

create or replace function public.codigo_crear(p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  if not acceso.valido(p_codigo) then return jsonb_build_object('ok', false, 'motivo', 'invalido'); end if;
  insert into acceso.codigos(user_id, hash) values (auth.uid(), extensions.crypt(p_codigo, extensions.gen_salt('bf', 10)))
    on conflict (user_id) do nothing;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'existe'); end if;
  return jsonb_build_object('ok', true, 'caduca', acceso.abrir_sesion());
end $$;

-- 5 fallos: 15 minutos sin poder probar. A partir de 10: un día entero.
create or replace function public.codigo_abrir(p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c acceso.codigos; v_n integer; v_hasta timestamptz;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  select * into c from acceso.codigos where user_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'crear'); end if;
  if c.bloqueado_hasta > now() then
    return jsonb_build_object('ok', false, 'motivo', 'espera', 'espera', ceil(extract(epoch from c.bloqueado_hasta - now()))::int);
  end if;
  if c.hash = extensions.crypt(coalesce(p_codigo, ''), c.hash) then
    update acceso.codigos set intentos = 0, bloqueado_hasta = null where user_id = c.user_id;
    return jsonb_build_object('ok', true, 'caduca', acceso.abrir_sesion());
  end if;
  v_n := c.intentos + 1;
  if v_n % 5 = 0 then v_hasta := now() + case when v_n >= 10 then interval '24 hours' else interval '15 minutes' end; end if;
  update acceso.codigos set intentos = v_n, bloqueado_hasta = v_hasta where user_id = c.user_id;
  return jsonb_build_object('ok', false, 'motivo', case when v_hasta is null then 'mal' else 'espera' end,
    'quedan', 5 - v_n % 5, 'espera', coalesce(ceil(extract(epoch from v_hasta - now()))::int, 0));
end $$;

create or replace function public.codigo_cerrar() returns void
language sql security definer set search_path = '' as $$
  delete from acceso.sesiones where user_id = auth.uid() and session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid;
$$;

-- Cambiarlo pide el actual y cierra las demás sesiones abiertas.
create or replace function public.codigo_cambiar(p_actual text, p_nuevo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if not acceso.valido(p_nuevo) then return jsonb_build_object('ok', false, 'motivo', 'invalido'); end if;
  r := public.codigo_abrir(p_actual);
  if not (r ->> 'ok')::boolean then return r; end if;
  update acceso.codigos set hash = extensions.crypt(p_nuevo, extensions.gen_salt('bf', 10)), updated_at = now() where user_id = auth.uid();
  delete from acceso.sesiones where user_id = auth.uid() and session_id <> (auth.jwt() ->> 'session_id')::uuid;
  return r;
end $$;

-- Administración: quién tiene código y quitárselo a quien lo olvide (nunca verlo).
create or replace function public.codigo_usuarios() returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin(auth.uid()) or not public.codigo_abierto() then raise exception using errcode = '42501', message = 'Solo administración.'; end if;
  return query select c.user_id from acceso.codigos c;
end $$;

create or replace function public.codigo_restablecer(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(auth.uid()) or not public.codigo_abierto() or p_user_id = auth.uid() then
    raise exception using errcode = '42501', message = 'Solo administración, y no sobre tu propio código.';
  end if;
  delete from acceso.sesiones where user_id = p_user_id;
  delete from acceso.codigos where user_id = p_user_id;
end $$;

-- Puerta de entrada de la API: se ejecuta antes de cada petición.
create or replace function public.codigo_puerta() returns void
language plpgsql stable set search_path = '' as $$
begin
  if auth.role() is distinct from 'authenticated' then return; end if;
  if coalesce(current_setting('request.path', true), '') ~ '(^|/)rpc/codigo_(estado|crear|abrir|cerrar)/?$' then return; end if;
  if not public.codigo_abierto() then
    raise exception using errcode = 'PT403', message = 'codigo_requerido', hint = 'Escribe tu código de acceso.';
  end if;
end $$;

revoke execute on all functions in schema acceso from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('codigo_abierto','codigo_estado','codigo_crear','codigo_abrir','codigo_cerrar','codigo_cambiar','codigo_usuarios','codigo_restablecer')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- La puerta la ejecuta cualquier petición, también las que no llevan sesión.
grant execute on function public.codigo_puerta() to anon, authenticated, service_role;

commit;
