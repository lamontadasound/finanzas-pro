-- Movimientos de socios sin efecto en caja (deudas compensadas…) y aportaciones
-- de capital ligadas a una factura o un ingreso (cuentan como capital, no como venta).
begin;
alter table public.movimientos_socios add column if not exists sin_efecto_caja boolean not null default false;
alter table public.movimientos_socios add column if not exists factura_id text references public.facturas(id) on delete set null;
alter table public.movimientos_socios add column if not exists ingreso_id text references public.ingresos(id) on delete set null;

-- Edu: 1.000 € de deuda compensada → no entra dinero en caja.
update public.movimientos_socios set sin_efecto_caja = true
where id = '5xycniuy2mmmxj1ckub' and socio_id = 'edu-montada' and fecha = '2026-12-04' and tipo = 'aportacion_personal' and cantidad = 1000;

-- Edu: 17.600 € de capital pagados con la factura 119 (Integración Digital y Eventos SL).
update public.movimientos_socios set factura_id = '82b897f8-3f47-4eca-8460-96aaa0970475'
where id = 'usggir1jynemxj1c1gz' and socio_id = 'edu-montada' and tipo = 'aportacion_personal' and cantidad = 17600
  and exists (select 1 from public.facturas f where f.id = '82b897f8-3f47-4eca-8460-96aaa0970475' and f.numero = '119');

-- Aplicada en Supabase el 2026-12-14.
commit;
