-- El CRM lee cada noche la carpeta «Ventas» del buzón en vez de recibir los correos por un webhook.
-- Hasta dónde ha leído (número del último correo) y el resultado de la última lectura.
-- Solo los escribe el servidor: la app los lee.
alter table public.crm_config
  add column if not exists carpeta_uid bigint,
  add column if not exists carpeta_validez text,
  add column if not exists carpeta_leida_en timestamptz,
  add column if not exists carpeta_resultado jsonb;
