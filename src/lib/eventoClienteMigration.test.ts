import migracion from '../../supabase/migrations/20261229210000_evento_cliente.sql?raw';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('enlaza eventos con fichas, sin cambiar los que ya hay, y se puede repetir', async () => {
  const db = new PGlite();
  await db.exec(`create table clientes(id text primary key, nombre text not null);
    create table ingresos(id text primary key, cliente text not null, base_imponible numeric);
    insert into clientes values('c1','Loot'); insert into ingresos values('e1','Feria',10);`);
  await db.exec(migracion); await db.exec(migracion);
  const e1 = async () => (await db.query(`select * from ingresos where id='e1'`)).rows[0];
  expect(await e1()).toEqual({ id: 'e1', cliente: 'Feria', base_imponible: '10', cliente_id: null });
  await db.exec(`update ingresos set cliente_id='c1' where id='e1'`);
  await expect(db.exec(`update ingresos set cliente_id='nadie' where id='e1'`)).rejects.toThrow();
  await db.exec(`delete from clientes where id='c1'`);
  expect(await e1()).toEqual({ id: 'e1', cliente: 'Feria', base_imponible: '10', cliente_id: null });
});
