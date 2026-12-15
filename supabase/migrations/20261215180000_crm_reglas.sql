-- CRM de La Montada (parte A: solo añade; no cambia ningún lead).
begin;
alter table public.sound_leads
  add column if not exists numero bigint,
  add column if not exists canal_otro text not null default '',
  add column if not exists recomendado_por text not null default '',
  add column if not exists hora_entrada time,
  add column if not exists hora_primer_contacto time,
  add column if not exists seguimientos int not null default 0 check (seguimientos >= 0),
  add column if not exists zona text not null default '',
  add column if not exists invitados int check (invitados >= 0),
  add column if not exists presupuesto_importe numeric(12,2) check (presupuesto_importe >= 0),
  add column if not exists motivo_perdida text check (motivo_perdida in ('precio','ghosting','competencia','no_busca','fecha','zona','cancelo','otro')),
  add column if not exists ultimo_aviso_en date,
  add column if not exists aviso_borrado_en date,
  add column if not exists aviso_borrado_para date,
  add column if not exists conservar_hasta date,
  add column if not exists anonimizado_en timestamptz;
create sequence if not exists public.sound_leads_numero_seq owned by public.sound_leads.numero;
update public.sound_leads l set numero = x.n from (select id, row_number() over (order by fecha, created_at, id) n from public.sound_leads) x where x.id = l.id and l.numero is null;
select setval('public.sound_leads_numero_seq', greatest(1, (select coalesce(max(numero), 1) from public.sound_leads)));
alter table public.sound_leads alter column numero set default nextval('public.sound_leads_numero_seq');
alter table public.sound_leads alter column numero set not null;
create unique index if not exists sound_leads_numero_idx on public.sound_leads (numero);
grant usage on sequence public.sound_leads_numero_seq to authenticated, service_role;

-- A quién se avisa por cada persona que atiende.
create table if not exists public.crm_personas (
  nombre text primary key, usuario_id uuid references public.profiles(id) on delete set null, email text);
insert into public.crm_personas (nombre, usuario_id) values
  ('Edu', '0d63d52a-3ba3-4bdc-b7a7-27260490c972'), ('Lola', 'ca780e2a-9b4e-4d52-9b79-980448e198fb'),
  ('Julia', 'f700fe77-98f4-4cda-8c75-2524e782afcd'), ('Marco', 'ce2e4c1e-2c53-42fe-87e2-0c1a9966a6d3'), ('Rodrigo', null)
  on conflict (nombre) do nothing;
-- activo_desde vacío = los automatismos (avisos, ghosting y borrado) están apagados.
create table if not exists public.crm_config (id int primary key default 1 check (id = 1), activo_desde date);
insert into public.crm_config (id) values (1) on conflict do nothing;
create table if not exists public.crm_push (
  endpoint text primary key, user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade, datos jsonb not null, created_at timestamptz not null default now());
-- Solo para el servidor: claves de los avisos push y qué días se ha ejecutado la tarea.
create table if not exists public.crm_claves (id int primary key default 1 check (id = 1), publica text not null, privada text not null);
create table if not exists public.crm_ejecuciones (dia date primary key, resultado jsonb, created_at timestamptz not null default now());

alter table public.crm_personas enable row level security;
alter table public.crm_config enable row level security;
alter table public.crm_push enable row level security;
alter table public.crm_claves enable row level security;
alter table public.crm_ejecuciones enable row level security;
revoke all on public.crm_personas, public.crm_config, public.crm_push, public.crm_claves, public.crm_ejecuciones from anon, authenticated;
grant all on public.crm_personas, public.crm_config, public.crm_push, public.crm_claves, public.crm_ejecuciones to service_role;
grant select on public.crm_config to authenticated;
grant select, insert, update, delete on public.crm_push to authenticated;
drop policy if exists crm_config_ver on public.crm_config;
create policy crm_config_ver on public.crm_config for select to authenticated using (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'view'));
drop policy if exists crm_push_propio on public.crm_push;
create policy crm_push_propio on public.crm_push for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Historial: todo cambio de un lead hecho en la app, sin copiar datos personales.
alter table public.mcp_auditoria alter column user_id drop not null;
create or replace function public.crm_historial() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  personales constant text[] := array['nombre','email','telefono','nif','direccion','notas','motivo'];
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  a jsonb := '{}'; d jsonb := '{}'; k text; pers text[] := '{}';
begin
  if tg_op = 'UPDATE' and old.anonimizado_en is not null and exists (select 1 from unnest(personales) c where o->c is distinct from n->c) then
    raise exception 'Este lead ya es anónimo: no se le pueden volver a poner datos personales.';
  end if;
  if auth.uid() is null then return null; end if; -- el conector y la tarea diaria apuntan lo suyo
  for k in select jsonb_object_keys(o || n) loop
    if o->k is not distinct from n->k then continue; end if;
    if tg_op = 'INSERT' and (n->k = 'null'::jsonb or n->k = '""'::jsonb or n->k = '[]'::jsonb) then continue; end if;
    if k = any(personales) then pers := pers || k;
    elsif k not in ('id','created_at','eliminado') then
      if tg_op <> 'INSERT' then a := a || jsonb_build_object(k, o->k); end if;
      if tg_op <> 'DELETE' then d := d || jsonb_build_object(k, n->k); end if;
    end if;
  end loop;
  if tg_op = 'UPDATE' and d = '{}' and pers = '{}' then return null; end if;
  if pers <> '{}' and tg_op <> 'DELETE' then d := d || jsonb_build_object('datos_personales_cambiados', to_jsonb(pers)); end if;
  insert into public.mcp_auditoria (user_id, via, herramienta, entidad, entidad_id, antes, despues)
  values (auth.uid(), 'App', case tg_op when 'INSERT' then 'create_lead' when 'DELETE' then 'delete_lead' else 'update_lead' end, 'lead',
    coalesce(new.id, old.id)::text, nullif(a, '{}'), d || jsonb_build_object('lead', 'Lead #' || coalesce(new.numero, old.numero)));
  return null;
end $$;
drop trigger if exists crm_historial on public.sound_leads;
create trigger crm_historial after insert or update or delete on public.sound_leads for each row execute function public.crm_historial();

-- Borra para siempre los datos personales de un lead perdido (y de su rastro en el Historial).
create or replace function public.crm_anonimizar(p_id uuid) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare num bigint; claves constant text[] := array['nombre','email','telefono','contacto_email','nif','direccion','notas','motivo','texto','mensaje'];
begin
  update public.sound_leads set nombre = 'Lead #' || numero, email = '', telefono = '', nif = '', direccion = '', notas = '', motivo = '', anonimizado_en = now()
   where id = p_id and estado = 'no_convertido' and anonimizado_en is null and (conservar_hasta is null or conservar_hasta <= current_date)
   returning numero into num;
  if num is null then return null; end if;
  update public.mcp_auditoria set antes = antes - claves, despues = despues - claves where entidad = 'lead' and entidad_id = p_id::text;
  delete from public.mcp_idempotencia i where to_jsonb(i)::text like '%' || p_id::text || '%';
  return num;
end $$;
revoke all on function public.crm_anonimizar(uuid), public.crm_historial() from public, anon, authenticated;
grant execute on function public.crm_anonimizar(uuid) to service_role;
commit;
