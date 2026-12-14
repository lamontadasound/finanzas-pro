-- Conector MCP para Claude: OAuth 2.1 (clientes, códigos, tokens), tokens
-- personales revocables, historial de cambios, idempotencia, límite de
-- llamadas y avisos descartados. Los tokens solo se guardan como hash SHA-256.
begin;

create table if not exists public.mcp_clientes (
  client_id text primary key,
  nombre text,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);
create table if not exists public.mcp_codigos (
  code_hash text primary key,
  client_id text not null references public.mcp_clientes(client_id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  expira timestamptz not null,
  usado boolean not null default false
);
create table if not exists public.mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tipo text not null check (tipo in ('oauth', 'personal')),
  nombre text not null,
  client_id text references public.mcp_clientes(client_id) on delete cascade,
  token_hash text not null unique,
  refresh_hash text unique,
  expira timestamptz not null,
  refresh_expira timestamptz,
  created_at timestamptz not null default now(),
  ultimo_uso timestamptz,
  revocado_en timestamptz
);
create table if not exists public.mcp_auditoria (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  via text not null default 'Claude',
  herramienta text not null,
  entidad text not null,
  entidad_id text,
  antes jsonb,
  despues jsonb,
  created_at timestamptz not null default now()
);
create index if not exists mcp_auditoria_fecha_idx on public.mcp_auditoria (created_at desc);
create table if not exists public.mcp_idempotencia (
  user_id uuid not null default auth.uid(),
  clave text not null,
  herramienta text not null,
  resultado jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, clave)
);
create table if not exists public.mcp_llamadas (
  user_id uuid not null,
  minuto timestamptz not null,
  n int not null default 0,
  primary key (user_id, minuto)
);
create table if not exists public.avisos_descartados (
  user_id uuid not null default auth.uid(),
  aviso_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, aviso_id)
);

alter table public.mcp_clientes enable row level security;
alter table public.mcp_codigos enable row level security;
alter table public.mcp_tokens enable row level security;
alter table public.mcp_auditoria enable row level security;
alter table public.mcp_idempotencia enable row level security;
alter table public.mcp_llamadas enable row level security;
alter table public.avisos_descartados enable row level security;
revoke all on public.mcp_clientes, public.mcp_codigos, public.mcp_tokens, public.mcp_auditoria, public.mcp_idempotencia, public.mcp_llamadas, public.avisos_descartados from anon, authenticated;
-- Lo que la app y el servidor (con la sesión del usuario) sí pueden tocar directamente:
grant select, insert on public.mcp_auditoria to authenticated;
grant select, insert on public.mcp_idempotencia to authenticated;
grant select, insert, delete on public.avisos_descartados to authenticated;
create policy auditoria_ver on public.mcp_auditoria for select to authenticated using (public.has_line_perm(auth.uid(), 'montada_sound', 'view'));
create policy auditoria_apuntar on public.mcp_auditoria for insert to authenticated with check (user_id = auth.uid());
create policy idem_propio on public.mcp_idempotencia for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy descartes_propios on public.avisos_descartados for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── Funciones (los tokens se generan y comprueban dentro de la base de datos) ──
create or replace function public.mcp_hash(p text) returns text language sql immutable
set search_path = public, extensions as $$ select encode(extensions.digest(p, 'sha256'), 'hex') $$;

create or replace function public.mcp_aleatorio() returns text language sql volatile
set search_path = public, extensions as $$ select encode(extensions.gen_random_bytes(32), 'hex') $$;

-- Registro dinámico de clientes (RFC 7591): claude.ai se registra solo.
create or replace function public.mcp_registrar_cliente(p_nombre text, p_redirect_uris text[])
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_id text; u text;
begin
  if p_redirect_uris is null or array_length(p_redirect_uris, 1) is null or array_length(p_redirect_uris, 1) > 10 then raise exception 'redirect_uris no válidas'; end if;
  foreach u in array p_redirect_uris loop
    if u !~ '^https://' and u !~ '^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/' then raise exception 'redirect_uri no permitida: %', u; end if;
  end loop;
  v_id := 'mcp_' || substr(public.mcp_aleatorio(), 1, 24);
  insert into public.mcp_clientes (client_id, nombre, redirect_uris) values (v_id, left(coalesce(p_nombre, 'Cliente'), 120), p_redirect_uris);
  return v_id;
end $$;

create or replace function public.mcp_cliente(p_client_id text)
returns json language sql security definer set search_path = public as $$
  select json_build_object('client_id', client_id, 'nombre', nombre, 'redirect_uris', redirect_uris) from public.mcp_clientes where client_id = p_client_id $$;

-- El usuario conectado en la app autoriza a Claude: código de un solo uso, 10 minutos.
create or replace function public.mcp_crear_codigo(p_client_id text, p_redirect_uri text, p_code_challenge text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  if not public.has_line_perm(auth.uid(), 'montada_sound', 'view') then raise exception 'Sin acceso a La Montada'; end if;
  if not exists (select 1 from public.mcp_clientes where client_id = p_client_id and p_redirect_uri = any(redirect_uris)) then raise exception 'Cliente o redirect_uri no válidos'; end if;
  if coalesce(length(p_code_challenge), 0) < 43 then raise exception 'Falta PKCE (S256)'; end if;
  v_code := public.mcp_aleatorio();
  insert into public.mcp_codigos (code_hash, client_id, user_id, redirect_uri, code_challenge, expira)
  values (public.mcp_hash(v_code), p_client_id, auth.uid(), p_redirect_uri, p_code_challenge, now() + interval '10 minutes');
  return v_code;
end $$;

create or replace function public.mcp_emitir(p_user uuid, p_tipo text, p_nombre text, p_client text, p_dias int)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_acc text := public.mcp_aleatorio(); v_ref text := public.mcp_aleatorio();
begin
  insert into public.mcp_tokens (user_id, tipo, nombre, client_id, token_hash, refresh_hash, expira, refresh_expira)
  values (p_user, p_tipo, p_nombre, p_client, public.mcp_hash(v_acc), case when p_tipo = 'oauth' then public.mcp_hash(v_ref) end,
          now() + make_interval(days => p_dias), case when p_tipo = 'oauth' then now() + interval '90 days' end);
  return json_build_object('access_token', v_acc, 'refresh_token', case when p_tipo = 'oauth' then v_ref end, 'expires_in', p_dias * 86400);
end $$;
revoke all on function public.mcp_emitir(uuid, text, text, text, int) from public, anon, authenticated;

-- Canje del código por tokens, comprobando PKCE (S256).
create or replace function public.mcp_canjear_codigo(p_code text, p_verifier text, p_client_id text, p_redirect_uri text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare c public.mcp_codigos;
begin
  select * into c from public.mcp_codigos where code_hash = public.mcp_hash(p_code) for update;
  if not found or c.usado or c.expira < now() or c.client_id <> p_client_id or c.redirect_uri <> p_redirect_uri then raise exception 'invalid_grant'; end if;
  if rtrim(translate(encode(extensions.digest(p_verifier, 'sha256'), 'base64'), '+/', '-_'), '=') <> c.code_challenge then raise exception 'invalid_grant'; end if;
  update public.mcp_codigos set usado = true where code_hash = c.code_hash;
  return public.mcp_emitir(c.user_id, 'oauth', coalesce((select nombre from public.mcp_clientes where client_id = c.client_id), 'Claude'), c.client_id, 1);
end $$;

-- Renovación con refresh token (rotativo: el anterior deja de valer).
create or replace function public.mcp_refrescar(p_refresh text, p_client_id text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare t public.mcp_tokens;
begin
  select * into t from public.mcp_tokens where refresh_hash = public.mcp_hash(p_refresh) for update;
  if not found or t.revocado_en is not null or t.refresh_expira < now() or t.client_id is distinct from p_client_id then raise exception 'invalid_grant'; end if;
  update public.mcp_tokens set revocado_en = now() where id = t.id;
  return public.mcp_emitir(t.user_id, 'oauth', t.nombre, t.client_id, 1);
end $$;

-- Comprueba un token y cuenta la llamada (máx. 120 por minuto y usuario).
create or replace function public.mcp_resolver_token(p_token text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare t public.mcp_tokens; v_n int; p public.profiles;
begin
  select * into t from public.mcp_tokens where token_hash = public.mcp_hash(p_token);
  if not found or t.revocado_en is not null or t.expira < now() then return null; end if;
  select * into p from public.profiles where id = t.user_id;
  if not found or not coalesce(p.activo, false) then return null; end if;
  insert into public.mcp_llamadas (user_id, minuto, n) values (t.user_id, date_trunc('minute', now()), 1)
  on conflict (user_id, minuto) do update set n = public.mcp_llamadas.n + 1 returning n into v_n;
  delete from public.mcp_llamadas where minuto < now() - interval '1 hour';
  update public.mcp_tokens set ultimo_uso = now() where id = t.id;
  return json_build_object('user_id', t.user_id, 'email', p.email, 'nombre', p.nombre, 'token_id', t.id, 'limite_superado', v_n > 120);
end $$;

-- Tokens personales (desde la página «Conectar con Claude»).
create or replace function public.mcp_crear_token_personal(p_nombre text)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  if not public.has_line_perm(auth.uid(), 'montada_sound', 'view') then raise exception 'Sin acceso a La Montada'; end if;
  return public.mcp_emitir(auth.uid(), 'personal', left(coalesce(nullif(trim(p_nombre), ''), 'Token personal'), 80), null, 365);
end $$;
create or replace function public.mcp_mis_tokens()
returns table (id uuid, tipo text, nombre text, created_at timestamptz, expira timestamptz, ultimo_uso timestamptz, revocado_en timestamptz)
language sql security definer set search_path = public as $$
  select id, tipo, nombre, created_at, expira, ultimo_uso, revocado_en from public.mcp_tokens where user_id = auth.uid() order by created_at desc $$;
create or replace function public.mcp_revocar_token(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.mcp_tokens set revocado_en = now() where id = p_id and user_id = auth.uid() and revocado_en is null $$;

grant execute on function public.mcp_registrar_cliente(text, text[]), public.mcp_cliente(text), public.mcp_canjear_codigo(text, text, text, text), public.mcp_refrescar(text, text), public.mcp_resolver_token(text) to anon, authenticated;
grant execute on function public.mcp_crear_codigo(text, text, text), public.mcp_crear_token_personal(text), public.mcp_mis_tokens(), public.mcp_revocar_token(uuid) to authenticated;
commit;
