-- Activa el código de acceso. Aplicar SOLO con la app nueva ya publicada.
-- Para desactivarlo en una urgencia:
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
--   drop policy codigo_requerido on storage.objects;
begin;
drop policy if exists codigo_requerido on storage.objects;
create policy codigo_requerido on storage.objects as restrictive for all to authenticated
  using ((select public.codigo_abierto())) with check ((select public.codigo_abierto()));
alter role authenticator set pgrst.db_pre_request = 'public.codigo_puerta';
commit;
notify pgrst, 'reload config';
