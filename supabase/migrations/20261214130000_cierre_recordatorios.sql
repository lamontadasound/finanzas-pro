-- Cierre de eventos: «Sin IVA» en gastos de evento (dato completo), socio
-- responsable de cada evento y usuario de la app de cada socio (para avisarle).
begin;
alter table public.gastos_evento add column if not exists sin_iva boolean not null default false;
alter table public.ingresos add column if not exists responsable_socio_id text references public.socios(id) on delete set null;
alter table public.socios add column if not exists usuario_id uuid references public.profiles(id) on delete set null;
update public.socios set usuario_id = 'f700fe77-98f4-4cda-8c75-2524e782afcd' where id = 'rf7slm4tcusms4igvio' and usuario_id is null; -- Julia
update public.socios set usuario_id = 'ce2e4c1e-2c53-42fe-87e2-0c1a9966a6d3' where id = 'c7b2309b-ca93-4ea4-b0c4-2837f4c4c554' and usuario_id is null; -- Marco
update public.socios set usuario_id = '0d63d52a-3ba3-4bdc-b7a7-27260490c972' where id = 'edu-montada' and usuario_id is null; -- Edu
-- Rodrigo no tiene usuario en la app.
commit;
-- Aplicada en Supabase el 2026-12-14.
