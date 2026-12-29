import base from '../../supabase/migrations/20261228120000_finanzas_personales.sql?raw';
import fijos from '../../supabase/migrations/20261229230000_gastos_mensuales.sql?raw';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('gastos mensuales: privados, se puede repetir y al borrar uno se conservan sus pagos', async () => {
  const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('app.uid',true),'')::uuid $$;
    grant usage on schema auth to authenticated; insert into auth.users values('${A}'),('${B}');`);
  await db.exec(base); await db.exec(fijos); await db.exec(fijos);
  const como = async (u: string) => { await db.exec(`reset role; select set_config('app.uid','${u}',false); set role authenticated;`); };
  await como(A);
  const c = (await db.query<{ id: string }>(`insert into personal_cuentas(nombre,tipo) values('x','banco') returning id`)).rows[0].id;
  const f = (await db.query<{ id: string }>(`insert into personal_gastos_fijos(nombre,importe,cuenta_id) values('Seguro',30,'${c}') returning id`)).rows[0].id;
  await db.exec(`insert into personal_movimientos(cuenta_id,tipo,importe,gasto_fijo_id) values('${c}','gasto',30,'${f}')`);
  await como(B);
  expect((await db.query('select * from personal_gastos_fijos')).rows).toHaveLength(0);
  await expect(db.exec(`insert into personal_gastos_fijos(nombre,importe,cuenta_id) values('Y',1,'${c}')`)).rejects.toThrow();
  await como(A);
  await expect(db.exec(`insert into personal_gastos_fijos(nombre,importe,cada_meses) values('Y',1,5)`)).rejects.toThrow();
  await db.exec('delete from personal_gastos_fijos');
  expect((await db.query('select importe::int i, gasto_fijo_id g from personal_movimientos')).rows).toEqual([{ i: 30, g: null }]);
});
