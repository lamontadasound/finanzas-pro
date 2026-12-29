import { describe, expect, it } from 'vitest';
import { patrimonio, type CuentaPersonal, type MovPersonal } from './personal';
import { analizarGastos, consejosGasto, estadoTarjeta, mesesDe } from './personalGastos';

const banco: CuentaPersonal = { id: 'b', nombre: 'Banco', tipo: 'banco', saldo: 1000, saldoFecha: '2026-11-30', saldoEn: '2026-11-30T10:00:00Z', ambito: 'empresa' };
const amex: CuentaPersonal = { ...banco, id: 'a', nombre: 'Tarjeta', tipo: 'tarjeta', saldo: 0, cargoDesde: 8, cargoHasta: 10, cargoCuentaId: 'b' };
let k = 0;
const m = (x: Partial<MovPersonal> = {}): MovPersonal => ({ id: String(k++), cuentaId: 'a', fecha: '2026-12-15', tipo: 'gasto', importe: 100, categoria: 'Comida', concepto: '', fijo: false, creadoEn: '2026-12-15T10:00:00Z', ...x });
const HOY = '2026-12-29';

describe('tarjeta que se cobra una vez al mes', () => {
  it('la compra sube lo que debes; el cobro lo baja, sale del banco y no es otro gasto', () => {
    const compra = m(), cobro = m({ tipo: 'traspaso', cuentaId: 'b', destinoId: 'a', fecha: '2026-12-20' });
    expect(patrimonio([banco, amex], [compra], HOY)).toMatchObject({ tengo: 1000, debo: 100, neto: 900 });
    expect(patrimonio([banco, amex], [compra, cobro], HOY)).toMatchObject({ tengo: 900, debo: 0, neto: 900 });
    expect(analizarGastos([compra, cobro], ['2026-12'], HOY).total).toBe(100);
  });
  it('sabe cuándo toca el cobro y si falta apuntarlo', () => {
    expect(estadoTarjeta(amex, [m()], HOY)).toMatchObject({ debe: 100, desde: '2027-01-08', hasta: '2027-01-10', sinApuntar: false });
    expect(estadoTarjeta(amex, [m()], '2027-01-05')).toMatchObject({ desde: '2027-01-08', sinApuntar: false });
    expect(estadoTarjeta(amex, [m()], '2027-01-12')).toMatchObject({ sinApuntar: true });
    const cobro = m({ tipo: 'traspaso', cuentaId: 'b', destinoId: 'a', fecha: '2027-01-09' });
    expect(estadoTarjeta(amex, [m(), cobro], '2027-01-12')).toMatchObject({ debe: 0, desde: '2027-02-08', sinApuntar: false });
  });
});

describe('en qué se gasta', () => {
  it('ordena por categoría y por sitio, juntando mayúsculas y tildes, sin contar lo futuro', () => {
    const a = analizarGastos([m({ concepto: 'Café Luz', importe: 3, categoria: 'Restaurantes' }), m({ concepto: 'cafe luz ', importe: 2, categoria: 'Restaurantes', evitable: true }), m({ importe: 15 }), m({ fecha: '2026-12-31', importe: 999 })], mesesDe('mes', '2026-12'), HOY);
    expect(a).toMatchObject({ total: 20, evitable: 2, categorias: [{ nombre: 'Comida', pct: 75 }, { nombre: 'Restaurantes', importe: 5, veces: 2, pct: 25 }], sitios: [{ nombre: 'Café Luz', importe: 5, veces: 2 }] });
    expect(mesesDe('trimestre', '2027-01')).toEqual(['2026-11', '2026-12', '2027-01']);
  });
  it('avisa si no llega para la tarjeta, de lo evitable y del gasto pequeño repetido', () => {
    const cafes = Array.from({ length: 5 }, () => m({ concepto: 'Café', importe: 4, categoria: 'Restaurantes', evitable: true }));
    const t = consejosGasto([m({ importe: 1200 }), ...cafes], [banco, amex], ['2026-12'], HOY);
    expect(t.map((x) => x.titulo.replace(/\s/g, ' '))).toEqual(['No llega para pagar Tarjeta', 'Donde más gastas: Comida', '20 € que podías evitar', 'Gasto pequeño que suma: Café']);
    expect(consejosGasto([], [banco], ['2026-12'], HOY)).toHaveLength(1);
  });
});
