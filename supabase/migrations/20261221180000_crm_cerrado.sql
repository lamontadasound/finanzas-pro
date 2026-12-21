-- CRM de La Montada: estado «cerrado» (cerrado sin saber si se convirtió). Solo añade.
-- Sin motivo obligatorio; sus datos personales se borran a los 30 días, como en los perdidos.
begin;
alter table public.sound_leads drop constraint if exists sound_leads_estado_check;
alter table public.sound_leads add constraint sound_leads_estado_check check (estado in ('pendiente','convertido','no_convertido','cerrado'));

create or replace function public.crm_anonimizar(p_id uuid) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare num bigint; claves constant text[] := array['nombre','email','telefono','contacto_email','nif','direccion','notas','motivo','texto','mensaje'];
begin
  update public.sound_leads set nombre = 'Lead #' || numero, email = '', telefono = '', nif = '', direccion = '', notas = '', motivo = '', anonimizado_en = now()
   where id = p_id and estado in ('no_convertido', 'cerrado') and anonimizado_en is null and (conservar_hasta is null or conservar_hasta <= current_date)
   returning numero into num;
  if num is null then return null; end if;
  update public.mcp_auditoria set antes = antes - claves, despues = despues - claves where entidad = 'lead' and entidad_id = p_id::text;
  delete from public.mcp_idempotencia i where to_jsonb(i)::text like '%' || p_id::text || '%';
  return num;
end $$;
revoke all on function public.crm_anonimizar(uuid) from public, anon, authenticated;
grant execute on function public.crm_anonimizar(uuid) to service_role;
commit;
