import { describe, expect, it } from 'vitest';
import { construirMovimientos, conSaldo, filtrarMovimientos, totalesMov, construirPendientes } from './movimientos';
import type { Gasto, GastoEvento, Ingreso, MovimientoSocio, Socio } from '../types';

const ing = {
  id: 'e1', area: 'montada', concepto: 'Boda Ana', cliente: 'Ana', tipoEvento: 'Boda', fechaEvento: '2026-10-10',
  baseImponible: 1000, porcentajeIVA: 21, importeIVA: 210, total: 1210, metodoPago: 'transferencia', estadoPago: 'pagado', pagosRecibidos: 1210,
  tieneReserva: true, reserva: 605, fechaCobroReserva: '2026-03-01', metodoPagoReserva: 'bizum', cuentaReserva: 'caixa', fechaPago: '2026-10-11', cuentaPago: 'bbva',
} as Ingreso;
const gev = { id: 'g1', ingresoId: 'e1', area: 'montada', fecha: '2026-10-10', concepto: 'DJ Julia', categoria: 'DJ', importe: 242, baseImponible: 200, importeIVA: 42, totalConIva: 242, estadoPago: 'pagado', socioId: 'j' } as GastoEvento;
const gen = [{ id: 'x', concepto: 'Seguro', fecha: '2026-05-01', fechaPago: '2026-05-03', estadoPago: 'pagado', baseImponible: 100, importeIVA: 0, total: 100, categoria: 'Seguros' } as Gasto, { id: 'y', concepto: 'Pendiente', fecha: '2026-11-01', estadoPago: 'pendiente', baseImponible: 50, importeIVA: 10.5, total: 60.5 } as Gasto];
const socs = [{ id: 'j', nombre: 'Julia' }] as Socio[];
const msoc = [{ id: 'm1', socioId: 'j', fecha: '2026-11-15', tipo: 'reparto_beneficio_cobrado', cantidad: 500, concepto: 'Reparto T3 2026' }, { id: 'm2', socioId: 'j', fecha: '2026-01-02', tipo: 'aportacion_personal', cantidad: 1000, concepto: '' }, { id: 'm3', socioId: 'j', fecha: '2026-01-02', tipo: 'beneficio_reinvertido', cantidad: 300, concepto: '' }] as MovimientoSocio[];

describe('movimientos', () => {
  const movs = construirMovimientos({ ingresos: [ing], gastos: gen, gastosEvento: [gev], movimientosSocios: msoc, socios: socs });
  it('junta cobros, gastos pagados y socios (no los gastos pendientes ni lo que no mueve caja)', () => {
    expect(movs.map((m) => [m.fecha, m.tipo, m.total, m.cuentaId ?? '']).sort()).toEqual([
      ['2026-01-02', 'Entrada', 1000, ''], ['2026-03-01', 'Entrada', 605, 'caixa'], ['2026-05-03', 'Salida', 100, ''],
      ['2026-10-10', 'Salida', 242, ''], ['2026-10-11', 'Entrada', 605, 'bbva'], ['2026-11-15', 'Salida', 500, ''],
    ]);
    const reserva = movs.find((m) => m.cuentaId === 'caixa')!;
    expect([reserva.base, reserva.iva, reserva.sublinea, reserva.metodo]).toEqual([500, 105, 'principal', 'bizum']);
  });
  it('saldo acumulado desde el primer saldo de Caja', () => {
    const s = conSaldo(movs, { fecha: '2026-03-01', importe: 2000 });
    expect(s.map((m) => m.saldo)).toEqual([undefined, undefined, 1900, 1658, 2263, 1763]);
    expect(conSaldo(movs).map((m) => m.saldo)).toEqual([1000, 1605, 1505, 1263, 1868, 1368]);
  });
  it('filtros y totales', () => {
    const f = filtrarMovimientos(movs, { desde: '2026-10-01', hasta: '2026-12-31' });
    expect(totalesMov(f)).toEqual({ entradas: 605, salidas: 742, diferencia: -137 });
    expect(filtrarMovimientos(movs, { texto: 'julia' }).map((m) => m.id)).toEqual(['gev:g1', 'soc:m1', 'soc:m2']);
    expect(filtrarMovimientos(movs, { socioId: 'j', tipo: 'Salida' }).length).toBe(2);
    expect(filtrarMovimientos(movs, { cuentaId: 'sin' }).length).toBe(4);
  });
  it('pendientes por cobrar y por pagar', () => {
    const p = construirPendientes({ ingresos: [{ ...ing, id: 'e2', estadoPago: 'parcial', pagosRecibidos: 0, tieneReserva: false, fechaPago: undefined, fechaEvento: '2027-01-10' } as Ingreso], gastos: gen, gastosEvento: [] });
    expect(p.map((m) => [m.fecha, m.tipo, m.total])).toEqual([['2026-11-01', 'Salida', 60.5], ['2027-01-10', 'Entrada', 1210]]);
  });
});
