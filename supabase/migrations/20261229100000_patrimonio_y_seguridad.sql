-- 1) Patrimonio: separa lo personal de la empresa y guarda lo invertido y tus porcentajes. Solo añade.
-- 2) Seguridad: quita permisos sobrantes a quien no ha iniciado sesión (las reglas por fila ya lo impedían).
begin;
alter table public.personal_cuentas
  add column if not exists ambito text not null default 'personal' check (ambito in ('personal','empresa')),
  add column if not exists aportado numeric(14,2) check (aportado >= 0),
  add column if not exists rendimiento_dia numeric(12,2),
  add column if not exists participaciones numeric(20,8) check (participaciones >= 0);
create table if not exists public.personal_ajustes (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  impuestos_pct numeric(5,2) not null default 20 check (impuestos_pct between 0 and 60),
  ahorro_pct numeric(5,2) not null default 20 check (ahorro_pct between 0 and 80),
  updated_at timestamptz not null default now()
);
alter table public.personal_ajustes enable row level security;
revoke all on public.personal_ajustes from anon, authenticated;
grant select, insert, update on public.personal_ajustes to authenticated;
drop policy if exists personal_ajustes_propios on public.personal_ajustes;
create policy personal_ajustes_propios on public.personal_ajustes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.backup_20260728_ingresos, public.backup_20260728_gastos, public.backup_20260728_gastos_evento, public.backup_20260728_equipo from anon, authenticated;
revoke all on public.reparto_asignaciones from anon;
-- Funciones que solo tienen sentido con sesión. Las del conector de Claude que se usan antes de entrar se quedan.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('emitir_numero_factura','fijar_numero_inicial_factura','crear_factura_rectificativa','registrar_error_sync_drive','registrar_sync_drive','admin_save_user','puede_sincronizar_factura','document_entity_permission','linea_de_ingreso','emisor_de_linea','mcp_crear_codigo','mcp_crear_token_personal','mcp_mis_tokens','mcp_revocar_token')
  loop
    execute format('grant execute on function %s to authenticated, service_role', f);
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
-- Lo que se cree a partir de ahora nace cerrado para quien no ha entrado.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
commit;
