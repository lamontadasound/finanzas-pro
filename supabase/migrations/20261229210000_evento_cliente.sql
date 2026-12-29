-- Cada evento puede apuntar a la ficha de su cliente en la Base de datos.
-- El nombre escrito en el evento no cambia. Si la ficha desaparece, el evento sigue.
alter table public.ingresos add column if not exists cliente_id text references public.clientes(id) on delete set null;
create index if not exists ingresos_cliente_id_idx on public.ingresos(cliente_id) where cliente_id is not null;
notify pgrst, 'reload schema';
