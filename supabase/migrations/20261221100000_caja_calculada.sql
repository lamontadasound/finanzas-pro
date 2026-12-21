-- Caja calculada de La Montada (21/12/2026). No cambia nada del pasado:
-- · cuentas_caja.metodos: qué métodos de pago van a cada cuenta (editable en Caja).
-- · equipo.cuenta_id / en_caja / iva_303: las compras de Inversiones nuevas salen de caja y su IVA va al 303.
--   El pedido de Prisma del 07/12/2026 no sale de caja (ya está en el saldo inicial) pero su IVA sí cuenta en el 303 del T4.
-- · La fecha de arranque se guarda en ajustes_linea (clave caja_calculada_desde) al activarla desde la app.
begin;
alter table public.cuentas_caja add column if not exists metodos text[] not null default '{}';
update public.cuentas_caja set metodos = '{efectivo}' where linea = 'montada_sound' and tipo = 'efectivo' and metodos = '{}';
update public.cuentas_caja set metodos = '{transferencia,tarjeta,bizum}' where linea = 'montada_sound' and nombre = 'CaixaBank' and metodos = '{}';

alter table public.equipo add column if not exists cuenta_id uuid references public.cuentas_caja(id) on delete set null;
alter table public.equipo add column if not exists en_caja boolean not null default false;
alter table public.equipo add column if not exists iva_303 boolean not null default false;
update public.equipo set iva_303 = true where id like 'prisma2652%' and fecha_compra = '2026-12-07' and proveedor = 'Grupo Prisma Pro';
commit;
