// @vitest-environment node
import { expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import a from '../../supabase/migrations/20261215180000_crm_reglas.sql?raw';
import b from '../../supabase/migrations/20261215190000_crm_listas.sql?raw';

const J = 'f700fe77-98f4-4cda-8c75-2524e782afcd';
it('numera, apunta en el Historial sin datos personales y anonimiza solo lo que toca', async () => {
  const db = new PGlite();
  const una = async (q: string) => (await db.query<Record<string, unknown>>(q)).rows[0];
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create function public.has_section_perm(uuid, text, text, text) returns boolean language sql as $$ select true $$;
    create table profiles(id uuid primary key); insert into profiles values ('${J}'),('0d63d52a-3ba3-4bdc-b7a7-27260490c972'),('ca780e2a-9b4e-4d52-9b79-980448e198fb'),('ce2e4c1e-2c53-42fe-87e2-0c1a9966a6d3');
    create table mcp_auditoria(id uuid default gen_random_uuid(), user_id uuid not null, via text, herramienta text, entidad text, entidad_id text, antes jsonb, despues jsonb, created_at timestamptz default now());
    create table mcp_idempotencia(user_id uuid, clave text, resultado jsonb);
    create table sound_leads(id uuid primary key default gen_random_uuid(), nombre text not null check(length(trim(nombre)) between 1 and 200), email text default '', telefono text default '', contacto text default '', nif text default '', direccion text default '', canal text default '', servicio text default 'otro', estado text default 'pendiente', motivo text default '', notas text default '', fecha date default current_date, cierre date, servicios_ofrecidos text[], eliminado boolean default false, created_at timestamptz default now(), check (estado <> 'no_convertido' or length(trim(motivo)) > 0));
    insert into sound_leads(id,nombre,email,fecha,notas,estado,motivo) values ('00000000-0000-0000-0000-000000000001','Ana García','ana@x.es','2026-11-02','texto','no_convertido','Precio'),('00000000-0000-0000-0000-000000000002','Luis','','2026-07-01','','pendiente','');
    insert into mcp_auditoria(user_id,herramienta,entidad,entidad_id,despues) values ('${J}','create_lead','lead','00000000-0000-0000-0000-000000000001','{"nombre":"Ana García","canal":"Web"}');
    insert into mcp_idempotencia values ('${J}','k','{"lead":{"id":"00000000-0000-0000-0000-000000000001","nombre":"Ana García"}}');`);
  await db.exec(a);
  await db.exec(a); // se puede repetir
  await db.exec(`update sound_leads set canal='Recomendación DJ Carlins', servicios_ofrecidos='{DJ solo,Casino}' where nombre='Luis'; update sound_leads set canal='bodas.net' where nombre='Ana García'`);
  await db.exec(b);
  await db.exec(b); // la segunda vez no cambia nada
  expect((await db.query('select canal, recomendado_por, servicios_ofrecidos, motivo_perdida, motivo from sound_leads order by numero')).rows).toEqual([
    { canal: 'Recomendación', recomendado_por: 'DJ Carlins', servicios_ofrecidos: ['DJ', 'Casino'], motivo_perdida: null, motivo: '' },
    { canal: 'Bodas.net', recomendado_por: '', servicios_ofrecidos: null, motivo_perdida: 'precio', motivo: 'Precio' }]);
  expect(await una(`select count(*)::int n from mcp_auditoria where herramienta='crm_migracion'`)).toEqual({ n: 2 });
  await db.exec(`delete from mcp_auditoria where herramienta='crm_migracion'`);
  expect((await db.query('select nombre, numero::int from sound_leads order by numero')).rows).toEqual([{ nombre: 'Luis', numero: 1 }, { nombre: 'Ana García', numero: 2 }]);

  await db.exec(`set app.uid = '${J}'; update sound_leads set telefono='600', contacto='Edu' where numero=1`);
  const h = await una(`select via, antes, despues from mcp_auditoria where entidad_id like '%2'`);
  expect(h).toMatchObject({ via: 'App', antes: { contacto: '' }, despues: { contacto: 'Edu', lead: 'Lead #1', datos_personales_cambiados: ['telefono'] } });
  expect(JSON.stringify(h)).not.toContain('600');
  await db.exec(`insert into sound_leads(nombre,canal) values ('Nuevo','Web'); delete from sound_leads where nombre='Nuevo'`);
  expect(await una(`select count(*)::int n from mcp_auditoria where herramienta in ('create_lead','delete_lead') and via='App'`)).toEqual({ n: 2 });
  await db.exec(`reset app.uid`);

  // Un pendiente o un convertido no se puede anonimizar, ni uno que se ha mantenido.
  expect(await una(`select crm_anonimizar('00000000-0000-0000-0000-000000000002') n`)).toEqual({ n: null });
  await db.exec(`update sound_leads set conservar_hasta = current_date + 5 where numero=2`);
  expect(await una(`select crm_anonimizar('00000000-0000-0000-0000-000000000001') n`)).toEqual({ n: null });
  await db.exec(`update sound_leads set conservar_hasta = null where numero=2`);
  expect(Number((await una(`select crm_anonimizar('00000000-0000-0000-0000-000000000001') n`)).n)).toBe(2);
  expect(await una(`select nombre,email,notas,motivo,motivo_perdida,estado from sound_leads where numero=2`)).toEqual({ nombre: 'Lead #2', email: '', notas: '', motivo: '', motivo_perdida: 'precio', estado: 'no_convertido' });
  expect(JSON.stringify((await db.query('select * from mcp_auditoria')).rows)).not.toContain('Ana');
  expect(await una('select count(*)::int n from mcp_idempotencia')).toEqual({ n: 0 });
  await expect(db.exec(`update sound_leads set nombre='Ana' where numero=2`)).rejects.toThrow(/ya es anónimo/);
}, 60_000);
