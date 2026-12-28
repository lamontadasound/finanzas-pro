-- Documentos de la empresa, trabajadores con sus contratos y conexión de Google Drive. Solo añade.
begin;
-- Trabajadores: datos personales, solo administración.
create table if not exists public.trabajadores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 160),
  relacion text not null default 'laboral' check (relacion in ('laboral','autonomo','socio')),
  puesto text not null default '',
  dni text not null default '',
  nacimiento date,
  nacionalidad text not null default '',
  direccion text not null default '',
  email text not null default '',
  telefono text not null default '',
  num_ss text not null default '',
  iban text not null default '',
  alta date,
  baja date,
  notas text not null default '' check (length(notas) <= 4000),
  created_at timestamptz not null default now(),
  check (baja is null or alta is null or baja >= alta)
);
create table if not exists public.trabajador_contratos (
  id uuid primary key default gen_random_uuid(),
  trabajador_id uuid not null references public.trabajadores(id) on delete restrict,
  titulo text not null default '',
  contenido jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists trabajador_contratos_trabajador on public.trabajador_contratos (trabajador_id);
-- Documentos: los de la empresa los ve quien tiene el apartado; los de un trabajador, solo administración.
create table if not exists public.empresa_documentos (
  id uuid primary key default gen_random_uuid(),
  trabajador_id uuid references public.trabajadores(id) on delete restrict,
  categoria text not null check (length(categoria) between 1 and 60),
  nombre text not null check (length(nombre) between 1 and 250),
  storage_path text not null unique,
  tamano bigint not null default 0,
  caduca date,
  subido_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (split_part(storage_path,'/',1) = case when trabajador_id is null then 'empresa' else 'trabajadores' end and split_part(storage_path,'/',2) = id::text)
);
create index if not exists empresa_documentos_trabajador on public.empresa_documentos (trabajador_id);

alter table public.trabajadores enable row level security;
alter table public.trabajador_contratos enable row level security;
alter table public.empresa_documentos enable row level security;
revoke all on public.trabajadores, public.trabajador_contratos, public.empresa_documentos from anon, authenticated;
grant select, insert, update, delete on public.trabajadores, public.trabajador_contratos, public.empresa_documentos to authenticated;
grant all on public.trabajadores, public.trabajador_contratos, public.empresa_documentos to service_role;
create policy trabajadores_admin on public.trabajadores for all to authenticated using (public.is_admin((select auth.uid()))) with check (public.is_admin((select auth.uid())));
create policy trabajador_contratos_admin on public.trabajador_contratos for all to authenticated using (public.is_admin((select auth.uid()))) with check (public.is_admin((select auth.uid())));
create policy empresa_docs_ver on public.empresa_documentos for select to authenticated using (public.is_admin(auth.uid()) or (trabajador_id is null and public.has_section_perm(auth.uid(),'montada_sound','documentos','view')));
create policy empresa_docs_crear on public.empresa_documentos for insert to authenticated with check (public.is_admin(auth.uid()) or (trabajador_id is null and public.has_section_perm(auth.uid(),'montada_sound','documentos','create')));
create policy empresa_docs_editar on public.empresa_documentos for update to authenticated using (public.is_admin(auth.uid()) or (trabajador_id is null and public.has_section_perm(auth.uid(),'montada_sound','documentos','edit'))) with check (public.is_admin(auth.uid()) or (trabajador_id is null and public.has_section_perm(auth.uid(),'montada_sound','documentos','edit')));
create policy empresa_docs_borrar on public.empresa_documentos for delete to authenticated using (public.is_admin(auth.uid()) or (trabajador_id is null and public.has_section_perm(auth.uid(),'montada_sound','documentos','delete')));

alter table public.user_line_permissions drop constraint if exists valid_sections;
alter table public.user_line_permissions add constraint valid_sections check (secciones is null or secciones <@ array['resumen','ingresos','gastos_eventos','gastos','inversiones','informes','reparto_socios','pagos','crm','clientes','contratos','calendario','presupuestos','facturas','resultados','documentos']::text[]);

insert into storage.buckets(id,name,public,file_size_limit) values('empresa','empresa',false,20971520) on conflict(id) do nothing;
create policy empresa_storage_ver on storage.objects for select to authenticated using (bucket_id='empresa' and (public.is_admin(auth.uid()) or (split_part(name,'/',1)='empresa' and public.has_section_perm(auth.uid(),'montada_sound','documentos','view'))));
create policy empresa_storage_subir on storage.objects for insert to authenticated with check (bucket_id='empresa' and (public.is_admin(auth.uid()) or (split_part(name,'/',1)='empresa' and public.has_section_perm(auth.uid(),'montada_sound','documentos','create'))));
create policy empresa_storage_borrar on storage.objects for delete to authenticated using (bucket_id='empresa' and (public.is_admin(auth.uid()) or (split_part(name,'/',1)='empresa' and (public.has_section_perm(auth.uid(),'montada_sound','documentos','delete') or (owner_id=auth.uid()::text and public.has_section_perm(auth.uid(),'montada_sound','documentos','create'))))));

-- Permiso de Google Drive: solo lo lee el servidor. Sin políticas: nadie desde la app.
create table if not exists public.drive_conexion (
  id int primary key default 1 check (id = 1),
  refresh_token text,
  conectado_por uuid,
  conectado_en timestamptz,
  estado text,
  estado_por uuid,
  estado_caduca timestamptz
);
alter table public.drive_conexion enable row level security;
revoke all on public.drive_conexion from anon, authenticated;
grant all on public.drive_conexion to service_role;
insert into public.drive_conexion(id) values(1) on conflict do nothing;
commit;
