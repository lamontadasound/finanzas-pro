import base from '../../supabase/migrations/20261228120000_finanzas_personales.sql?raw';
import tarjetas from '../../supabase/migrations/20261229220000_tarjetas_personales.sql?raw';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('añade tarjetas sin tocar lo que hay, se puede repetir y no deja usar cuentas de otra persona', async () => {
  const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('app.uid',true),'')::uuid $$;
    insert into auth.users values('${A}'),('${B}');`);
  await db.exec(base);
  const id = async (u: string, tipo: string, extra = '') => (await db.query<{ id: string }>(`insert into personal_cuentas(user_id,nombre,tipo${extra && ',cargo_cuenta_id'}) values('${u}','x','${tipo}'${extra && `,'${extra}'`}) returning id`)).rows[0].id;
  const banco = await id(A, 'banco');
  await expect(id(A, 'tarjeta')).rejects.toThrow();
  await db.exec(tarjetas); await db.exec(tarjetas);
  const t = await id(A, 'tarjeta', banco);
  await expect(id(B, 'tarjeta', banco)).rejects.toThrow();
  await db.exec(`insert into personal_movimientos(user_id,cuenta_id,tipo,importe) values('${A}','${t}','gasto',5)`);
  expect((await db.query('select evitable from personal_movimientos')).rows).toEqual([{ evitable: false }]);
  await db.exec(`delete from personal_cuentas where id='${banco}'`);
  expect((await db.query(`select user_id, cargo_cuenta_id from personal_cuentas where id='${t}'`)).rows).toEqual([{ user_id: A, cargo_cuenta_id: null }]);
});
