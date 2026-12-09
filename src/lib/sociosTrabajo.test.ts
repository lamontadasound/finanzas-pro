import { describe, expect, it } from 'vitest';
import { socioEnTexto, cobradoPorTrabajo } from './sociosTrabajo';

const S = [{ id: 'j', nombre: 'Julia' }, { id: 'r', nombre: 'Rodrigo' }, { id: 'e', nombre: 'Edu' }, { id: 'm', nombre: 'Marco' }];
describe('socios en los gastos', () => {
  it('reconoce al socio por su nombre o alias, como palabra completa', () => {
    expect(socioEnTexto('DJ boda — Julia Centeno', S)?.id).toBe('j');
    expect(socioEnTexto('Técnico: MARCO REGIDOR', S)?.id).toBe('m');
    expect(socioEnTexto('Factura Eduma montaje', S)?.id).toBe('e');
    expect(socioEnTexto('Educación vial', S)).toBeUndefined();
    expect(socioEnTexto('Marcos de fotos', S)).toBeUndefined();
    expect(socioEnTexto('Julia y Marco', S)).toBeUndefined(); // dos socios: no se adivina
    expect(socioEnTexto('', S)).toBeUndefined();
  });
  it('suma lo cobrado por trabajar en el periodo, sin IVA', () => {
    const m = cobradoPorTrabajo([
      { socioId: 'j', fecha: '2026-10-05', baseImponible: 300 },
      { socioId: 'j', fecha: '2026-11-05', baseImponible: undefined, importe: 121, importeIVA: 21 },
      { socioId: 'm', fecha: '2026-06-01', baseImponible: 500 },
      { socioId: undefined, fecha: '2026-10-05', baseImponible: 999 },
    ], '2026-10-01', '2026-12-31');
    expect([...m]).toEqual([['j', 400]]);
  });
});
