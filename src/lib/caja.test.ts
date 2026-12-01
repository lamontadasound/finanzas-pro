import { describe, expect, it } from 'vitest';
import { cajaVacia, resumenCaja, validarGasto, leerCaja, ordenarGastos, type Caja } from './caja';

const caja = (): Caja => ({
  fechaSaldos: '2026-12-01',
  saldos: { montada: 6000, montadaEfectivo: 800, casino: 1500, instalaciones: 2500 },
  gastos: [
    { id: '1', fecha: '2026-12-02', concepto: 'Gasolina', cuenta: 'montadaEfectivo', importe: 60.5 },
    { id: '2', fecha: '2026-12-03', concepto: 'Cartas casino', cuenta: 'casino', importe: 120 },
    { id: '3', fecha: '2026-11-20', concepto: 'Ya contado en el saldo', cuenta: 'montada', importe: 999 },
  ],
});

describe('caja', () => {
  it('queda = lo que había − los gastos desde la fecha del saldo', () => {
    const r = resumenCaja(caja());
    expect(r.cuentas.map((c) => [c.id, c.queda])).toEqual([['montada', 6000], ['montadaEfectivo', 739.5], ['casino', 1380], ['instalaciones', 2500]]);
    expect([r.habia, r.gastado, r.queda, r.montadaQueda]).toEqual([10800, 180.5, 10619.5, 6739.5]);
  });
  it('un gasto del mismo día del saldo sí descuenta', () => {
    const c = caja(); c.gastos = [{ id: 'x', fecha: '2026-12-01', concepto: 'Hoy', cuenta: 'montada', importe: 100 }];
    expect(resumenCaja(c).cuentas[0].queda).toBe(5900);
  });
  it('céntimos sin errores', () => {
    const c = cajaVacia('2026-12-01'); c.saldos.casino = 0.3;
    c.gastos = [{ id: 'a', fecha: '2026-12-01', concepto: 'a', cuenta: 'casino', importe: 0.1 }, { id: 'b', fecha: '2026-12-01', concepto: 'b', cuenta: 'casino', importe: 0.2 }];
    expect(Object.is(resumenCaja(c).cuentas[2].queda, 0)).toBe(true);
  });
  it('valida el gasto', () => {
    const g = { id: 'g', fecha: '2026-12-01', concepto: 'x', cuenta: 'casino' as const, importe: 10 };
    expect(validarGasto(g)).toBeNull();
    expect(validarGasto({ ...g, concepto: ' ' })).toMatch(/en qué/);
    expect(validarGasto({ ...g, importe: 0 })).toMatch(/mayor que 0/);
    expect(validarGasto({ ...g, fecha: '' })).toMatch(/fecha/);
  });
  it('lee lo guardado aunque esté roto o incompleto', () => {
    expect(leerCaja(null, '2026-12-01')).toEqual(cajaVacia('2026-12-01'));
    expect(leerCaja('{roto', '2026-12-01')).toEqual(cajaVacia('2026-12-01'));
    const c = leerCaja(JSON.stringify({ fechaSaldos: '2026-11-01', saldos: { casino: '15.5' }, gastos: [{ id: 'a', fecha: '2026-11-02', concepto: 'x', cuenta: 'casino', importe: 5 }, { basura: 1 }] }), '2026-12-01');
    expect(c.saldos).toEqual({ montada: 0, montadaEfectivo: 0, casino: 15.5, instalaciones: 0 });
    expect(c.gastos).toHaveLength(1);
    expect(leerCaja(JSON.stringify(caja()), '2026-12-09')).toEqual(caja());
  });
  it('gastos más recientes primero', () => {
    expect(ordenarGastos(caja().gastos).map((g) => g.id)).toEqual(['2', '1', '3']);
  });
});
