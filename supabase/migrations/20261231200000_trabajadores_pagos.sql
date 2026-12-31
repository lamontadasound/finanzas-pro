-- Trabajadores: autónomo, SL o alta, con su IVA y su IRPF, y cada gasto enlazado con el trabajador al que se paga. Solo añade.
begin;
alter table public.trabajadores add column if not exists iva numeric(5,2) check (iva between 0 and 21);
alter table public.trabajadores add column if not exists retencion numeric(5,2) check (retencion between 0 and 50);
alter table public.trabajadores drop constraint if exists trabajadores_relacion_check;
alter table public.trabajadores add constraint trabajadores_relacion_check check (relacion in ('laboral','autonomo','sl','socio'));
-- «restrict»: no se puede borrar a alguien con pagos, para no perder lo que se le ha pagado.
alter table public.gastos add column if not exists trabajador_id uuid references public.trabajadores(id) on delete restrict;
alter table public.gastos_evento add column if not exists trabajador_id uuid references public.trabajadores(id) on delete restrict;
create index if not exists gastos_trabajador on public.gastos (trabajador_id) where trabajador_id is not null;
create index if not exists gastos_evento_trabajador on public.gastos_evento (trabajador_id) where trabajador_id is not null;
notify pgrst, 'reload schema';
commit;
