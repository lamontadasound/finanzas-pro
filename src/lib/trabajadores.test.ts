import { expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import mig from '../../supabase/migrations/20261231200000_trabajadores_pagos.sql?raw';
import type { Gasto, GastoEvento, Ingreso } from '../types';
import { cuentasDe, datosDeTrabajador, pagosDeTrabajador, pagosSinEnlazar, resumenPagos } from './trabajadores';
import { conMetodo } from './cobros';
import { pendienteDe, totalesEvento } from './contabilidad';
import { clausulasTrabajador, contratoTrabajadorPdf, nuevoContratoTrabajador, nuevoTrabajador } from './contratoTrabajador';

const T = (relacion: 'autonomo' | 'sl' | 'laboral', x = {}) => ({ id: 't', nombre: 'Jorge Calderero', relacion, iva: null, retencion: null, ...x });
it('autónomo + IVA − IRPF, SL solo + IVA, alta sin IVA', () => {
  expect(cuentasDe(T('autonomo'), 200)).toMatchObject({ importeIva: 42, irpf: 14, aPagar: 228 });
  expect(cuentasDe(T('autonomo', { retencion: 15 }), 200).aPagar).toBe(212);
  expect(cuentasDe(T('sl'), 200)).toMatchObject({ irpf: 0, aPagar: 242 });
  expect(cuentasDe(T('laboral'), 200)).toMatchObject({ importeIva: 0, irpf: 0, aPagar: 200 });
});
it('suma lo pagado en transferencia y en papel, y encuentra los que lo nombran sin confundir nombres', () => {
  const g = (x: object) => ({ id: 'x', area: 'montada', fecha: '2026-12-01', concepto: '', baseImponible: 100, total: 100, estadoPago: 'pagado', ...x }) as unknown as Gasto;
  const d = { gastos: [{ ...g({ id: 'a', metodoPago: 'transferencia' }), ...datosDeTrabajador(T('autonomo'), 200) }, g({ id: 'b', trabajadorId: 't', metodoPago: 'efectivo' }), g({ id: 'c', concepto: 'Jorge (técnico)' }), g({ id: 'd', concepto: 'Jorgelina' }), g({ id: 'e', concepto: 'Jorge', socioId: 's' })],
    gastosEvento: [{ id: 'f', area: 'montada', fecha: '2026-12-02', concepto: 'Jorge', importe: 50, trabajadorId: 't', ingresoId: 'i', estadoPago: 'pendiente' } as GastoEvento], ingresos: [{ id: 'i', concepto: 'Boda' } as Ingreso] };
  expect(resumenPagos(pagosDeTrabajador('t', d))).toEqual({ transfer: 228, papel: 100, pagado: 328, pendiente: 50 });
  expect(pagosDeTrabajador('t', d)[0].evento).toBe('Boda');
  expect(pagosSinEnlazar('Jorge Calderero', d).map((p) => p.id)).toEqual(['c']);
});
it('evento: la reserva en papel no lleva IVA y el resto en transferencia sí', () => {
  let i = { area: 'montada', lineaNegocio: 'montada_sound', estadoPago: 'parcial', baseImponible: 1000, porcentajeIVA: 21, importeIVA: 210, total: 1210, tieneReserva: true, reserva: 400, numeroReservas: 1, reservaIncluyeIva: true, restanteIncluyeIva: true, metodoPago: 'transferencia' } as Partial<Ingreso>;
  i = { ...i, ...conMetodo(i, 'reserva', 'efectivo') }; i = { ...i, ...totalesEvento(i) };
  expect(i).toMatchObject({ total: 1126, importeIVA: 126, metodoPagoReserva: 'efectivo' }); expect(pendienteDe(i as Ingreso)).toBe(726);
  i = { ...i, ...conMetodo(i, 'reserva', 'transferencia') }; expect(totalesEvento(i).total).toBe(1210);
  const conFactura = conMetodo({ ...i, porcentajeIVA: 21, facturaEmitida: true }, 'reserva', 'efectivo');
  expect(conFactura.reservaIncluyeIva).toBe(true); expect(conFactura.porcentajeIVA).toBeUndefined();
});
it('contrato para todos los eventos, y con una SL firma su representante', () => {
  const base = { ...nuevoTrabajador(), nombre: 'Prueba' }, texto = (c: Parameters<typeof clausulasTrabajador>[0]) => JSON.stringify(clausulasTrabajador(c));
  expect(texto(nuevoContratoTrabajador(base))).toMatch(/todos los eventos.*precio acordado en cada evento.*retención/);
  const sl = nuevoContratoTrabajador({ ...base, relacion: 'sl' }); expect(texto(sl)).toContain('La Empresa colaboradora'); expect(texto(sl)).not.toContain('retención');
  expect(contratoTrabajadorPdf(sl, { razonSocial: '', nif: '', direccion: '' }).getNumberOfPages()).toBeGreaterThan(0);
  expect(nuevoContratoTrabajador({ ...base, relacion: 'laboral' }).tipo).toBe('fijo_discontinuo');
});
it('migración: admite SL, se puede repetir y no deja borrar a quien tiene pagos', async () => {
  const db = new PGlite();
  await db.exec(`create table trabajadores(id uuid primary key default gen_random_uuid(), nombre text, relacion text not null default 'laboral' check (relacion in ('laboral','autonomo','socio'))); create table gastos(id text primary key); create table gastos_evento(id text primary key);`);
  await db.exec(mig); await db.exec(mig);
  await db.exec(`insert into trabajadores(nombre,relacion,iva) values('X','sl',21); insert into gastos(id,trabajador_id) select 'g',id from trabajadores;`);
  await expect(db.exec('delete from trabajadores')).rejects.toThrow();
  await expect(db.exec(`insert into trabajadores(nombre,relacion) values('Y','otra')`)).rejects.toThrow();
});
