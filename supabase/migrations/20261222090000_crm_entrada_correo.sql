-- CRM de La Montada: entrada automática de leads por correo, actividad y avisos con hora.
-- Solo añade. Todo queda APAGADO (crm_config.automatico = false) hasta activarlo en Ajustes → CRM.
begin;

-- ── Configuración ────────────────────────────────────────────────────────────
alter table public.crm_config
  add column if not exists automatico boolean not null default false,       -- entrada de correos + avisos
  add column if not exists automatico_desde date,
  add column if not exists modo_revision boolean not null default true,     -- leads nuevos esperan «Aprobar»
  add column if not exists revision_desde date,
  add column if not exists responsables text[] not null default array['Edu','Lola','Julia','Rodrigo','Marco'],
  add column if not exists turno int not null default 0,
  add column if not exists direccion_entrada text not null default '',
  add column if not exists ignorar text[] not null default array[
    'amazon.', 'thomann.', 'leroymerlin.', 'grupoprisma', 'madridhifi', 'sertranin', 'paypal.', 'stripe.', 'vercel.', 'supabase.', 'hostinger.', 'google.com', 'cloudmailin',
    'asunto:factura', 'asunto:invoice', 'asunto:recibo', 'asunto:newsletter', 'asunto:pago recibido', 'asunto:confirmación de pedido'];

-- Secreto del correo de entrada y del temporizador: solo el servidor lo lee; Ajustes lo enseña a quien administra.
alter table public.crm_claves add column if not exists entrada_secreto text not null default encode(extensions.gen_random_bytes(24), 'hex');
alter table public.crm_claves add column if not exists tick_secreto text not null default encode(extensions.gen_random_bytes(24), 'hex');
alter table public.crm_claves alter column publica drop not null, alter column privada drop not null;
-- La fila la crea el servidor con las claves de los avisos push (y entonces se generan estas dos).

-- ── Leads ────────────────────────────────────────────────────────────────────
alter table public.sound_leads
  add column if not exists origen text not null default 'manual' check (origen in ('manual','correo','conector')),
  add column if not exists correo_id uuid,
  add column if not exists revisar text[] not null default '{}',             -- campos dudosos («Revisar»)
  add column if not exists en_revision boolean not null default false,       -- modo revisión: espera Aprobar/Corregir
  add column if not exists aprobado_sin_cambios boolean,
  add column if not exists etapa text check (etapa in ('conversacion','presupuesto','reunion')),
  add column if not exists aviso_contacto int not null default 0 check (aviso_contacto between 0 and 3),
  add column if not exists cliente_escribio_en timestamptz;

-- ── Correos recibidos ────────────────────────────────────────────────────────
create table if not exists public.crm_correos (
  id uuid primary key default gen_random_uuid(),
  message_id text not null unique,
  recibido_en timestamptz not null default now(),
  de text not null default '', de_nombre text not null default '', asunto text not null default '',
  texto text not null default '', adjuntos jsonb not null default '[]', cabeceras jsonb not null default '{}',
  canal text,
  resultado text not null default 'pendiente' check (resultado in ('pendiente','lead_creado','actividad','ignorado','error','prueba')),
  motivo text not null default '',
  lead_id uuid references public.sound_leads(id) on delete set null,
  datos jsonb,
  intentos int not null default 0,
  procesado_en timestamptz
);
create index if not exists crm_correos_recibido_idx on public.crm_correos (recibido_en desc);

-- ── Actividad de cada lead ───────────────────────────────────────────────────
create table if not exists public.crm_actividades (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.sound_leads(id) on delete cascade,
  creado_en timestamptz not null default now(),
  tipo text not null check (tipo in ('correo_entrante','contactado','escrito','aviso','estado','asignado','revision')),
  canal text check (canal in ('llamada','whatsapp','email','bodasnet')),
  texto text not null default '',
  correo_id uuid references public.crm_correos(id) on delete set null,
  usuario_id uuid default auth.uid()
);
create index if not exists crm_actividades_lead_idx on public.crm_actividades (lead_id, creado_en desc);

-- Envíos ya hechos (resúmenes, informes): una vez por clave.
create table if not exists public.crm_envios (clave text primary key, creado_en timestamptz not null default now(), resultado jsonb);

-- Siguiente responsable por turnos (atómico).
create or replace function public.crm_turno() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r text[]; t int;
begin
  update public.crm_config set turno = turno + 1 where id = 1 returning responsables, turno - 1 into r, t;
  if r is null or cardinality(r) = 0 then return null; end if;
  return r[(t % cardinality(r)) + 1];
end $$;

-- Al borrar los datos personales de un lead, también los de sus correos y su actividad.
create or replace function public.crm_anonimizar(p_id uuid) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare num bigint; claves constant text[] := array['nombre','email','telefono','contacto_email','nif','direccion','notas','motivo','texto','mensaje'];
begin
  update public.sound_leads set nombre = 'Lead #' || numero, email = '', telefono = '', nif = '', direccion = '', notas = '', motivo = '', anonimizado_en = now()
   where id = p_id and estado in ('no_convertido', 'cerrado') and anonimizado_en is null and (conservar_hasta is null or conservar_hasta <= current_date)
   returning numero into num;
  if num is null then return null; end if;
  update public.mcp_auditoria set antes = antes - claves, despues = despues - claves where entidad = 'lead' and entidad_id = p_id::text;
  delete from public.mcp_idempotencia i where to_jsonb(i)::text like '%' || p_id::text || '%';
  update public.crm_correos set de = '', de_nombre = '', asunto = '', texto = '', adjuntos = '[]', cabeceras = '{}', datos = null where lead_id = p_id;
  update public.crm_actividades set texto = '' where lead_id = p_id;
  return num;
end $$;

-- ── Permisos ─────────────────────────────────────────────────────────────────
alter table public.crm_correos enable row level security;
alter table public.crm_actividades enable row level security;
alter table public.crm_envios enable row level security;
revoke all on public.crm_correos, public.crm_actividades, public.crm_envios from anon, authenticated;
grant all on public.crm_correos, public.crm_actividades, public.crm_envios to service_role;
grant select, update on public.crm_correos to authenticated;
grant select, insert on public.crm_actividades to authenticated;
drop policy if exists crm_correos_ver on public.crm_correos;
create policy crm_correos_ver on public.crm_correos for select to authenticated using (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'view'));
drop policy if exists crm_correos_editar on public.crm_correos;
create policy crm_correos_editar on public.crm_correos for update to authenticated using (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'edit')) with check (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'edit'));
drop policy if exists crm_actividades_ver on public.crm_actividades;
create policy crm_actividades_ver on public.crm_actividades for select to authenticated using (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'view'));
drop policy if exists crm_actividades_crear on public.crm_actividades;
create policy crm_actividades_crear on public.crm_actividades for insert to authenticated with check (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'edit') and usuario_id = auth.uid());
-- La configuración la cambia quien administra el CRM.
grant update (automatico, automatico_desde, modo_revision, revision_desde, responsables, direccion_entrada, ignorar) on public.crm_config to authenticated;
drop policy if exists crm_config_editar on public.crm_config;
create policy crm_config_editar on public.crm_config for update to authenticated using (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'edit')) with check (public.has_section_perm(auth.uid(), 'montada_sound', 'crm', 'edit'));
-- «Me lo quedo»: cada usuario ve solo qué persona del CRM es.
grant select (nombre, usuario_id) on public.crm_personas to authenticated;
drop policy if exists crm_personas_propia on public.crm_personas;
create policy crm_personas_propia on public.crm_personas for select to authenticated using (usuario_id = auth.uid());
revoke all on function public.crm_turno(), public.crm_anonimizar(uuid) from public, anon, authenticated;
grant execute on function public.crm_turno(), public.crm_anonimizar(uuid) to service_role;
commit;

-- ── Temporizador: cada 15 minutos llama a la app (avisos con hora y resúmenes) ──
-- La app no hace nada mientras crm_config.automatico sea false.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('crm-tick') where exists (select 1 from cron.job where jobname = 'crm-tick');
select cron.schedule('crm-tick', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://finanzas-pro10.vercel.app/api/crm?ruta=tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Crm-Tick', (select tick_secreto from public.crm_claves where id = 1)),
    body := '{}'::jsonb, timeout_milliseconds := 55000)
$$);
