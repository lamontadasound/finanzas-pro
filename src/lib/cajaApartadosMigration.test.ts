import mig from '../../supabase/migrations/20261231100000_caja_apartados_y_retencion.sql?raw';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('caja por apartado: renombra, crea las nuevas con su saldo, conserva el historial y se puede repetir', async () => {
  const db = new PGlite();
  await db.exec(`create table cuentas_caja(id uuid primary key default gen_random_uuid(), linea text not null default 'montada_sound', nombre text not null, tipo text not null, activa boolean default true, orden int, metodos text[] not null default '{}', unique(linea,nombre));
    create table saldos_caja(id uuid primary key default gen_random_uuid(), cuenta_id uuid not null references cuentas_caja(id), fecha date not null, importe numeric(12,2) not null, nota text);
    create table gastos(id text primary key, fecha_pago text); create table gastos_evento(id text primary key); create table equipo(id text primary key);
    insert into cuentas_caja(nombre,tipo,orden,metodos) values('CaixaBank','banco',1,'{transferencia,tarjeta,bizum}'),('Efectivo','efectivo',3,'{efectivo}');
    insert into saldos_caja(cuenta_id,fecha,importe) select id,'2026-12-26',1190.19 from cuentas_caja where nombre='CaixaBank';
    insert into gastos values('g1',null);`);
  await db.exec(mig); await db.exec(mig);
  const r = await db.query(`select c.nombre, c.sublinea, s.importe::float i, s.fecha::text f from cuentas_caja c join saldos_caja s on s.cuenta_id=c.id order by c.orden, s.fecha`);
  expect(r.rows).toEqual([
    { nombre: 'Revolut', sublinea: 'principal', i: 1190.19, f: '2026-12-26' }, { nombre: 'Revolut', sublinea: 'principal', i: 236.7, f: '2026-12-30' },
    { nombre: 'Papel', sublinea: 'principal', i: 1500, f: '2026-12-30' }, { nombre: 'Revolut Casino', sublinea: 'casino', i: 54.24, f: '2026-12-30' },
    { nombre: 'CaixaBank', sublinea: 'instalaciones', i: 0, f: '2026-12-30' }, { nombre: 'Papel Instalaciones', sublinea: 'instalaciones', i: 0, f: '2026-12-30' },
  ]);
  await db.exec(`insert into gastos_evento(id,tipo_proveedor,porcentaje_retencion,fecha_pago) values('a','autonomo',7,'2027-01-05'); update equipo set sublinea='casino'`);
  await expect(db.exec(`insert into gastos(id,tipo_proveedor) values('b','otro')`)).rejects.toThrow();
  await expect(db.exec(`insert into gastos(id,porcentaje_retencion) values('c',80)`)).rejects.toThrow();
});
