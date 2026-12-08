-- La Montada · caja en cuentas, sublíneas con reparto propio, socio en gastos,
-- cuenta en cobros y gastos, cierre de eventos y facturas ligadas a varios eventos.
-- Solo añade: no borra ni cambia datos existentes.

begin;

-- ── Caja: cuentas y saldos ───────────────────────────────────────────────
create table if not exists public.cuentas_caja (
  id uuid primary key default gen_random_uuid(),
  linea text not null default 'montada_sound',
  nombre text not null check (length(trim(nombre)) > 0),
  tipo text not null check (tipo in ('banco', 'efectivo')),
  iban text,
  activa boolean not null default true,
  orden int not null default 0,
  created_at timestamptz not null default now(),
  unique (linea, nombre)
);
insert into public.cuentas_caja (linea, nombre, tipo, orden) values
  ('montada_sound', 'Revolut', 'banco', 1),
  ('montada_sound', 'BBVA', 'banco', 2),
  ('montada_sound', 'Efectivo', 'efectivo', 3)
on conflict (linea, nombre) do nothing;

create table if not exists public.saldos_caja (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references public.cuentas_caja(id) on delete restrict,
  fecha date not null,
  importe numeric(12,2) not null,
  nota text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists saldos_caja_cuenta_fecha_idx on public.saldos_caja (cuenta_id, fecha desc, created_at desc);

-- ── Ajustes de la línea (colchón de caja…) ───────────────────────────────
create table if not exists public.ajustes_linea (
  linea text not null,
  clave text not null,
  valor jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (linea, clave)
);
insert into public.ajustes_linea (linea, clave, valor) values ('montada_sound', 'colchon_caja', '5000')
on conflict (linea, clave) do nothing;

-- ── Socio Edu en La Montada ──────────────────────────────────────────────
insert into public.socios (id, nombre, porcentaje, created_at, activo, linea_negocio, observaciones)
select 'edu-montada', 'Edu', 0, now()::text, true, 'montada_sound', 'Socio de La Montada (Eduma)'
where not exists (select 1 from public.socios where linea_negocio = 'montada_sound' and nombre = 'Edu');

-- ── Reparto por sublínea (porcentajes con fecha desde) ───────────────────
create table if not exists public.reparto_sublineas (
  id uuid primary key default gen_random_uuid(),
  sublinea text not null check (sublinea in ('principal', 'casino', 'instalaciones')),
  socio_id text not null references public.socios(id) on delete restrict,
  porcentaje numeric(5,2) not null check (porcentaje >= 0 and porcentaje <= 100),
  desde date not null,
  created_at timestamptz not null default now(),
  unique (sublinea, socio_id, desde)
);
with s as (
  select nombre, (array_agg(id order by created_at))[1] as id from public.socios
  where linea_negocio = 'montada_sound' and activo and nombre in ('Julia', 'Rodrigo', 'Edu', 'Marco') group by nombre
), p(sublinea, nombre, pct) as (values
  ('principal', 'Julia', 50), ('principal', 'Rodrigo', 20), ('principal', 'Edu', 20), ('principal', 'Marco', 10),
  ('casino', 'Marco', 40), ('casino', 'Julia', 30), ('casino', 'Rodrigo', 20), ('casino', 'Edu', 10),
  ('instalaciones', 'Marco', 40), ('instalaciones', 'Julia', 30), ('instalaciones', 'Edu', 20), ('instalaciones', 'Rodrigo', 10)
)
insert into public.reparto_sublineas (sublinea, socio_id, porcentaje, desde)
select p.sublinea, s.id, p.pct, date '2026-01-01' from p join s using (nombre)
on conflict (sublinea, socio_id, desde) do nothing;

-- ── Socio que cobra por trabajar y cuenta de cada movimiento ─────────────
alter table public.gastos add column if not exists socio_id text references public.socios(id) on delete set null;
alter table public.gastos add column if not exists cuenta_id uuid references public.cuentas_caja(id) on delete set null;
alter table public.gastos_evento add column if not exists socio_id text references public.socios(id) on delete set null;
alter table public.gastos_evento add column if not exists cuenta_id uuid references public.cuentas_caja(id) on delete set null;
alter table public.ingresos add column if not exists cuenta_reserva uuid references public.cuentas_caja(id) on delete set null;
alter table public.ingresos add column if not exists cuenta_reserva_2 uuid references public.cuentas_caja(id) on delete set null;
alter table public.ingresos add column if not exists cuenta_pago uuid references public.cuentas_caja(id) on delete set null;
alter table public.movimientos_socios add column if not exists cuenta_id uuid references public.cuentas_caja(id) on delete set null;

-- ── Cierre de eventos ────────────────────────────────────────────────────
alter table public.ingresos add column if not exists estado_cierre text not null default 'abierto' check (estado_cierre in ('abierto', 'cerrado'));
alter table public.ingresos add column if not exists cerrado_en timestamptz;
alter table public.ingresos add column if not exists motivo_sin_factura text;

-- ── Facturas ligadas a uno o varios eventos ──────────────────────────────
create table if not exists public.factura_eventos (
  factura_id text not null references public.facturas(id) on delete cascade,
  ingreso_id text not null references public.ingresos(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (factura_id, ingreso_id)
);
insert into public.factura_eventos (factura_id, ingreso_id)
select f.id, f.ingreso_id from public.facturas f join public.ingresos i on i.id = f.ingreso_id
on conflict do nothing;

-- ── Permisos: como el resto de tablas de La Montada ──────────────────────
do $$
declare t text;
begin
  foreach t in array array['cuentas_caja', 'saldos_caja', 'ajustes_linea', 'reparto_sublineas', 'factura_eventos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists scoped_read on public.%I', t);
    execute format('drop policy if exists scoped_create on public.%I', t);
    execute format('drop policy if exists scoped_edit on public.%I', t);
    execute format('drop policy if exists scoped_delete on public.%I', t);
    execute format('create policy scoped_read on public.%I for select to authenticated using (public.has_line_perm(auth.uid(), ''montada_sound'', ''view''))', t);
    execute format('create policy scoped_create on public.%I for insert to authenticated with check (public.has_line_perm(auth.uid(), ''montada_sound'', ''create''))', t);
    execute format('create policy scoped_edit on public.%I for update to authenticated using (public.has_line_perm(auth.uid(), ''montada_sound'', ''edit'')) with check (public.has_line_perm(auth.uid(), ''montada_sound'', ''edit''))', t);
    execute format('create policy scoped_delete on public.%I for delete to authenticated using (public.has_line_perm(auth.uid(), ''montada_sound'', ''delete''))', t);
  end loop;
end $$;

commit;

-- 2026-12-08 (después): Julia pide quitar Revolut; la cuenta de banco de La Montada es CaixaBank.
-- update public.cuentas_caja set nombre = 'CaixaBank' where linea = 'montada_sound' and nombre = 'Revolut'
--   and not exists (select 1 from public.saldos_caja s where s.cuenta_id = cuentas_caja.id);
