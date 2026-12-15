-- CRM de La Montada (parte B): pasa los leads a las listas cerradas. Se aplica
-- después de que Julia vea los cambios. No borra texto: el motivo escrito se conserva.
begin;
alter table public.sound_leads drop constraint if exists sound_leads_check;
alter table public.sound_leads drop constraint if exists sound_leads_motivo_obligatorio;
alter table public.sound_leads add constraint sound_leads_motivo_obligatorio check (estado <> 'no_convertido' or motivo_perdida is not null or length(trim(motivo)) > 0);

create temp table crm_antes on commit drop as select id, numero, canal, recomendado_por, servicios_ofrecidos, motivo_perdida from public.sound_leads;

update public.sound_leads set
  recomendado_por = case when lower(trim(canal)) in ('boca a boca', 'visto en boda') then trim(canal)
                         when trim(canal) ~* '^recomendaci[oó]n\s+\S' then trim(regexp_replace(trim(canal), '^recomendaci[oó]n\s+', '', 'i'))
                         else recomendado_por end,
  canal = case when lower(trim(canal)) = 'bodas.net' then 'Bodas.net'
               when lower(trim(canal)) = 'meta' then 'Meta (anuncios)'
               when lower(trim(canal)) in ('chat gpt', 'chatgpt') then 'ChatGPT / IA'
               when lower(trim(canal)) in ('boca a boca', 'visto en boda') or trim(canal) ~* '^recomendaci[oó]n' then 'Recomendación'
               else trim(canal) end,
  servicios_ofrecidos = array_replace(array_replace(servicios_ofrecidos, 'Pack montaje completo', 'Pack normal'), 'DJ solo', 'DJ');

update public.sound_leads set motivo_perdida = case
    when motivo ~* 'precio|presupuesto' then 'precio'
    when motivo ~* 'no volvieron|no contest' then 'ghosting'
    when motivo ~* 'grupo' then 'no_busca'
    when motivo ~* 'disponib|fecha' then 'fecha'
    else 'otro' end
  where estado = 'no_convertido' and motivo_perdida is null;

insert into public.mcp_auditoria (user_id, via, herramienta, entidad, entidad_id, antes, despues)
  select null, 'App', 'crm_migracion', 'lead', l.id::text,
    jsonb_build_object('canal', a.canal, 'servicios_ofrecidos', a.servicios_ofrecidos, 'motivo_perdida', a.motivo_perdida),
    jsonb_build_object('lead', 'Lead #' || l.numero, 'canal', l.canal, 'recomendado_por', l.recomendado_por, 'servicios_ofrecidos', l.servicios_ofrecidos, 'motivo_perdida', l.motivo_perdida)
  from public.sound_leads l join crm_antes a using (id)
  where (a.canal, a.recomendado_por, a.servicios_ofrecidos, a.motivo_perdida) is distinct from (l.canal, l.recomendado_por, l.servicios_ofrecidos, l.motivo_perdida);
commit;
