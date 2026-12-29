import { expect, it } from 'vitest';
import type { MovPersonal } from './personal';
import { faltanEn, siguiente, tocaEn, totalAlMes, type GastoFijo } from './gastosFijos';

const f = (x: Partial<GastoFijo> = {}): GastoFijo => ({ id: 'a', nombre: 'Alquiler', importe: 600, cadaMeses: 1, cobro: '2026-10-31', categoria: 'Casa', ...x });
const pago = (gastoFijoId: string, fecha: string) => ({ gastoFijoId, fecha } as MovPersonal);
it('reparte por meses lo que no se paga cada mes', () => { expect(totalAlMes([f(), f({ importe: 360, cadaMeses: 12 }), f({ importe: 100, cadaMeses: 3 })])).toBe(663.33); });
it('sabe en qué meses toca, también con el día 31 y sin contar antes del primero', () => {
  expect([tocaEn(f(), '2026-11'), tocaEn(f(), '2026-09'), tocaEn(f({ cadaMeses: 12 }), '2027-02'), tocaEn(f({ cadaMeses: 12 }), '2027-10')]).toEqual(['2026-11-30', undefined, undefined, '2027-10-31']);
});
it('un pago apuntado deja de faltar y pasa al siguiente', () => {
  expect(faltanEn([f()], [], '2026-12')).toHaveLength(1); expect(faltanEn([f()], [pago('a', '2026-12-30')], '2026-12')).toHaveLength(0);
  expect([siguiente(f(), [], '2026-12-29'), siguiente(f(), [pago('a', '2026-12-30')], '2026-12-29'), siguiente(f({ cobro: '2027-03-05', cadaMeses: 12 }), [], '2026-12-29')]).toEqual(['2026-12-31', '2027-01-31', '2027-03-05']);
});
