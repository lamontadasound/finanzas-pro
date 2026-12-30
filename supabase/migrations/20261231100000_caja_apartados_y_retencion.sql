-- Caja por apartado (Audiovisual, Casino, Instalaciones), día de cobro y retención de los gastos,
-- e inversiones por apartado. Añade columnas y cuentas, renombra dos cuentas y no borra nada. Se puede repetir.
begin;
alter table public.cuentas_caja add column if not exists sublinea text not null default 'principal';
alter table public.cuentas_caja drop constraint if exists cuentas_caja_sublinea_check;
alter table public.cuentas_caja add constraint cuentas_caja_sublinea_check check (sublinea in ('principal', 'casino', 'instalaciones'));

-- La cuenta de Audiovisual es Revolut (la de CaixaBank pasa a ser la de Instalaciones) y el efectivo se llama Papel.
update public.cuentas_caja set nombre = 'Revolut' where linea = 'montada_sound' and nombre = 'CaixaBank' and sublinea = 'principal'
  and not exists (select 1 from public.cuentas_caja x where x.linea = 'montada_sound' and x.nombre = 'Revolut');
update public.cuentas_caja set nombre = 'Papel' where linea = 'montada_sound' and nombre = 'Efectivo'
  and not exists (select 1 from public.cuentas_caja x where x.linea = 'montada_sound' and x.nombre = 'Papel');
insert into public.cuentas_caja (linea, nombre, tipo, orden, sublinea, metodos) values
  ('montada_sound', 'Revolut Casino', 'banco', 4, 'casino', array['transferencia', 'tarjeta', 'bizum']),
  ('montada_sound', 'CaixaBank', 'banco', 5, 'instalaciones', array['transferencia', 'tarjeta', 'bizum']),
  ('montada_sound', 'Papel Instalaciones', 'efectivo', 6, 'instalaciones', array['efectivo'])
on conflict (linea, nombre) do nothing;

-- Saldos que ha dicho Julia el 31/12/2026: son el cierre del 30, así que lo del 31 en adelante ya suma y resta solo.
insert into public.saldos_caja (cuenta_id, fecha, importe, nota)
select c.id, date '2026-12-30', v.importe, 'Saldo dicho por Julia el 31/12/2026'
from (values ('Revolut', 236.70), ('Papel', 1500.00), ('Revolut Casino', 54.24), ('CaixaBank', 0.00), ('Papel Instalaciones', 0.00)) v(nombre, importe)
join public.cuentas_caja c on c.linea = 'montada_sound' and c.nombre = v.nombre
where not exists (select 1 from public.saldos_caja s where s.cuenta_id = c.id and s.nota = 'Saldo dicho por Julia el 31/12/2026');

-- Gastos: a quién se paga (empresa o autónomo), su retención y el día en que se cobra.
alter table public.gastos add column if not exists tipo_proveedor text;
alter table public.gastos add column if not exists porcentaje_retencion numeric(5,2);
alter table public.gastos_evento add column if not exists tipo_proveedor text;
alter table public.gastos_evento add column if not exists porcentaje_retencion numeric(5,2);
alter table public.gastos_evento add column if not exists fecha_pago text;
alter table public.gastos drop constraint if exists gastos_proveedor_retencion_check;
alter table public.gastos add constraint gastos_proveedor_retencion_check check ((tipo_proveedor is null or tipo_proveedor in ('empresa', 'autonomo')) and (porcentaje_retencion is null or porcentaje_retencion between 0 and 50));
alter table public.gastos_evento drop constraint if exists gastos_evento_proveedor_retencion_check;
alter table public.gastos_evento add constraint gastos_evento_proveedor_retencion_check check ((tipo_proveedor is null or tipo_proveedor in ('empresa', 'autonomo')) and (porcentaje_retencion is null or porcentaje_retencion between 0 and 50));

-- Inversiones: de qué apartado son (vacío = Audiovisual).
alter table public.equipo add column if not exists sublinea text;
alter table public.equipo drop constraint if exists equipo_sublinea_check;
alter table public.equipo add constraint equipo_sublinea_check check (sublinea is null or sublinea in ('principal', 'casino', 'instalaciones'));
notify pgrst, 'reload schema';
commit;
