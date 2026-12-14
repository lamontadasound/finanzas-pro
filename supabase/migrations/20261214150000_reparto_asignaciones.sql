-- Reparto por trimestre y sublínea + aportaciones de capital en dinero o trabajo.
-- 1) Cada reparto de beneficio se asigna a uno o varios trimestres y, si se quiere,
--    a una sublínea (Audiovisual = principal, Casino, Instalaciones). Sin sublínea = null.
-- 2) Aportaciones de capital: forma (dinero/trabajo) y estado (pendiente/pagado).

create table if not exists public.reparto_asignaciones (
  id uuid primary key default gen_random_uuid(),
  movimiento_id text not null references public.movimientos_socios(id) on delete cascade,
  anio int not null check (anio between 2000 and 2100),
  trimestre int not null check (trimestre between 1 and 4),
  sublinea text check (sublinea in ('principal', 'casino', 'instalaciones')),
  importe numeric(12, 2) not null check (importe > 0),
  created_at timestamptz not null default now()
);
create index if not exists reparto_asignaciones_mov on public.reparto_asignaciones (movimiento_id);
alter table public.reparto_asignaciones enable row level security;
grant select, insert, update, delete on public.reparto_asignaciones to authenticated;

drop policy if exists reparto_asig_ver on public.reparto_asignaciones;
drop policy if exists reparto_asig_crear on public.reparto_asignaciones;
drop policy if exists reparto_asig_editar on public.reparto_asignaciones;
drop policy if exists reparto_asig_borrar on public.reparto_asignaciones;
create policy reparto_asig_ver on public.reparto_asignaciones for select to authenticated
  using (public.has_line_perm(auth.uid(), 'montada_sound', 'view') and exists (select 1 from public.movimientos_socios m where m.id = movimiento_id));
create policy reparto_asig_crear on public.reparto_asignaciones for insert to authenticated
  with check (public.has_line_perm(auth.uid(), 'montada_sound', 'create') and exists (select 1 from public.movimientos_socios m where m.id = movimiento_id));
create policy reparto_asig_editar on public.reparto_asignaciones for update to authenticated
  using (public.has_line_perm(auth.uid(), 'montada_sound', 'edit')) with check (public.has_line_perm(auth.uid(), 'montada_sound', 'edit'));
-- Al editar un reparto se sustituyen sus asignaciones (no borra dinero: el movimiento sigue).
create policy reparto_asig_borrar on public.reparto_asignaciones for delete to authenticated
  using (public.has_line_perm(auth.uid(), 'montada_sound', 'edit'));

-- Repartos ya registrados: al trimestre de su fecha (o al de su concepto «Reparto T3 2026»), sin sublínea.
insert into public.reparto_asignaciones (movimiento_id, anio, trimestre, sublinea, importe)
select m.id,
  coalesce((regexp_match(m.concepto, '^Reparto T([1-4]) (\d{4})$'))[2]::int, extract(year from m.fecha::date)::int),
  coalesce((regexp_match(m.concepto, '^Reparto T([1-4]) (\d{4})$'))[1]::int, extract(quarter from m.fecha::date)::int),
  null, round(m.cantidad::numeric, 2)
from public.movimientos_socios m
where m.tipo = 'reparto_beneficio_cobrado' and m.cantidad > 0
  and not exists (select 1 from public.reparto_asignaciones a where a.movimiento_id = m.id);

alter table public.movimientos_socios add column if not exists forma_aportacion text check (forma_aportacion in ('dinero', 'trabajo'));
alter table public.movimientos_socios add column if not exists estado_aportacion text check (estado_aportacion in ('pendiente', 'pagado'));

-- Comprobación
select (select count(*) from public.reparto_asignaciones) as asignaciones,
       (select count(*) from public.movimientos_socios where tipo = 'reparto_beneficio_cobrado') as repartos,
       (select sum(importe) from public.reparto_asignaciones) as importe_asignado;
