-- Finanzas personales: cuentas y movimientos de cada usuario. Solo añade.
-- Privado: cada persona ve y toca únicamente lo suyo; ni los administradores de la app lo ven.
begin;
create table if not exists public.personal_cuentas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  tipo text not null check (tipo in ('banco','papel','ahorro','inversion','bien','deuda')),
  saldo numeric(14,2) not null default 0,
  saldo_fecha date not null default current_date,
  saldo_en timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create table if not exists public.personal_movimientos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cuenta_id uuid not null,
  destino_id uuid,
  fecha date not null default current_date,
  tipo text not null check (tipo in ('gasto','ingreso','traspaso')),
  importe numeric(14,2) not null check (importe > 0),
  categoria text not null default 'Otros' check (length(categoria) <= 60),
  concepto text not null default '' check (length(concepto) <= 200),
  fijo boolean not null default false,
  created_at timestamptz not null default now(),
  check ((tipo = 'traspaso') = (destino_id is not null)),
  check (destino_id is null or destino_id <> cuenta_id),
  -- La cuenta tiene que ser de la misma persona. Con movimientos no se puede borrar.
  foreign key (cuenta_id, user_id) references public.personal_cuentas (id, user_id),
  foreign key (destino_id, user_id) references public.personal_cuentas (id, user_id)
);
create index if not exists personal_cuentas_user on public.personal_cuentas (user_id);
create index if not exists personal_movimientos_user on public.personal_movimientos (user_id, fecha desc);
alter table public.personal_cuentas enable row level security;
alter table public.personal_movimientos enable row level security;
drop policy if exists personal_cuentas_propias on public.personal_cuentas;
create policy personal_cuentas_propias on public.personal_cuentas for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists personal_movimientos_propios on public.personal_movimientos;
create policy personal_movimientos_propios on public.personal_movimientos for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.personal_cuentas, public.personal_movimientos from anon;
grant select, insert, update, delete on public.personal_cuentas, public.personal_movimientos to authenticated;
commit;
