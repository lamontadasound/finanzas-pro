import { describe, expect, it } from 'vitest';
import { consejos, mesAnterior, patrimonio, resumenMes, saldoDe, type CuentaPersonal, type MovPersonal } from './personal';

const c = (x: Partial<CuentaPersonal> = {}): CuentaPersonal => ({ id: 'b', nombre: 'Banco', tipo: 'banco', saldo: 1000, saldoFecha: '2026-12-10', saldoEn: '2026-12-10T10:00:00Z', ...x });
const m = (x: Partial<MovPersonal> = {}): MovPersonal => ({ id: Math.random().toString(), cuentaId: 'b', fecha: '2026-12-15', tipo: 'gasto', importe: 100, categoria: 'Comida', concepto: '', fijo: false, creadoEn: '2026-12-15T10:00:00Z', ...x });
const HOY = '2026-12-28';

describe('saldo personal', () => {
  it('suma ingresos y resta gastos posteriores al saldo', () => {
    expect(saldoDe(c(), [m(), m({ tipo: 'ingreso', importe: 250.5 })], HOY)).toBe(1150.5);
  });
  it('lo del mismo día cuenta solo si se apuntó después; lo anterior y lo futuro, no', () => {
    expect(saldoDe(c(), [m({ fecha: '2026-12-10', creadoEn: '2026-12-10T12:00:00Z' })], HOY)).toBe(900);
    expect(saldoDe(c(), [m({ fecha: '2026-12-10', creadoEn: '2026-12-10T08:00:00Z' }), m({ fecha: '2026-12-01' }), m({ fecha: '2027-01-02' })], HOY)).toBe(1000);
  });
  it('un traspaso no cambia el patrimonio, y pagar una deuda la baja', () => {
    const cs = [c(), c({ id: 'a', tipo: 'ahorro', saldo: 0 }), c({ id: 'd', tipo: 'deuda', saldo: 500 })];
    expect(patrimonio(cs, [], HOY)).toMatchObject({ tengo: 1000, debo: 500, neto: 500 });
    const p = patrimonio(cs, [m({ tipo: 'traspaso', destinoId: 'a', importe: 300 }), m({ tipo: 'traspaso', destinoId: 'd', importe: 200 })], HOY);
    expect(p).toMatchObject({ tengo: 800, debo: 300, neto: 500, disponible: 800 });
  });
});

describe('mes y consejos', () => {
  it('los traspasos no son gasto ni ingreso', () => {
    expect(resumenMes([m(), m({ importe: 50, categoria: 'Casa', fijo: true }), m({ tipo: 'traspaso', destinoId: 'a' }), m({ tipo: 'ingreso', importe: 400 })], '2026-12'))
      .toMatchObject({ ingresado: 400, gastado: 150, ahorro: 250, fijos: 50, categorias: [{ nombre: 'Comida', importe: 100 }, { nombre: 'Casa', importe: 50 }] });
    expect(mesAnterior('2027-01')).toBe('2026-12');
  });
  it('sin datos no inventa nada', () => {
    expect(consejos([], [], HOY).map((x) => x.titulo)).toEqual(['Empieza por tus cuentas']);
    expect(consejos([c()], [m()], HOY).map((x) => x.titulo)).toEqual(['Faltan datos para compararte']);
  });
  it('avisa del colchón, del ahorro y de la categoría que sube', () => {
    const nov = [m({ fecha: '2026-11-05', importe: 900 }), m({ fecha: '2026-11-05', tipo: 'ingreso', importe: 1000 })];
    const t = consejos([c()], [...nov, m({ importe: 1200, fecha: '2026-12-05' })], HOY);
    expect(t.map((x) => x.titulo)).toEqual(['Completa tu colchón', 'Ahorras el 10 %', 'Este mes gastas más en Comida']);
  });
});
