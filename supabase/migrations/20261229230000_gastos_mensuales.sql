-- Finanzas personales: gastos que se repiten (alquiler, seguro, cuotas…). Solo añade. Cada persona ve solo lo suyo.
begin;
create table if not exists public.personal_gastos_fijos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  importe numeric(14,2) not null check (importe > 0),
  cada_meses smallint not null default 1 check (cada_meses in (1,2,3,6,12)),
  cobro date not null default current_date,
  categoria text not null default 'Otros' check (length(categoria) <= 60),
  cuenta_id uuid,
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (cuenta_id, user_id) references public.personal_cuentas (id, user_id) on delete set null (cuenta_id)
);
create index if not exists personal_gastos_fijos_user on public.personal_gastos_fijos (user_id);
alter table public.personal_gastos_fijos enable row level security;
drop policy if exists personal_gastos_fijos_propios on public.personal_gastos_fijos;
create policy personal_gastos_fijos_propios on public.personal_gastos_fijos for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.personal_gastos_fijos from anon, authenticated;
grant select, insert, update, delete on public.personal_gastos_fijos to authenticated;
-- Qué pago corresponde a qué gasto mensual: así no se pide dos veces.
alter table public.personal_movimientos add column if not exists gasto_fijo_id uuid;
alter table public.personal_movimientos drop constraint if exists personal_movimientos_fijo_fkey;
alter table public.personal_movimientos add constraint personal_movimientos_fijo_fkey foreign key (gasto_fijo_id, user_id)
  references public.personal_gastos_fijos (id, user_id) on delete set null (gasto_fijo_id);
notify pgrst, 'reload schema';
commit;
