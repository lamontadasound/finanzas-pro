-- El CRM mira la bandeja de entrada además de «Ventas», y cada 5 minutos en vez de una vez al día.
alter table public.crm_config
  add column if not exists entrada_uid bigint,
  add column if not exists entrada_validez text;
select cron.alter_job((select jobid from cron.job where jobname = 'crm-tick'), schedule := '*/5 * * * *');
