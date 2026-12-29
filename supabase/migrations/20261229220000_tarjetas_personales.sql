-- Finanzas personales: tarjetas que se cobran una vez al mes y gastos que se podían evitar. Solo añade.
begin;
alter table public.personal_cuentas drop constraint if exists personal_cuentas_tipo_check;
alter table public.personal_cuentas add constraint personal_cuentas_tipo_check check (tipo in ('banco','papel','ahorro','inversion','bien','deuda','tarjeta'));
alter table public.personal_cuentas
  add column if not exists cargo_desde smallint check (cargo_desde between 1 and 31),
  add column if not exists cargo_hasta smallint check (cargo_hasta between 1 and 31),
  add column if not exists cargo_cuenta_id uuid;
-- La cuenta de la que se cobra tiene que ser de la misma persona.
alter table public.personal_cuentas drop constraint if exists personal_cuentas_cargo_fkey;
alter table public.personal_cuentas add constraint personal_cuentas_cargo_fkey foreign key (cargo_cuenta_id, user_id)
  references public.personal_cuentas (id, user_id) on delete set null (cargo_cuenta_id);
alter table public.personal_movimientos add column if not exists evitable boolean not null default false;
notify pgrst, 'reload schema';
commit;
