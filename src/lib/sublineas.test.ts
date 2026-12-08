import { describe, expect, it } from 'vitest';
import { sublineaDeTipo, resultadosPorSublinea } from './sublineas';
import type { GastoEvento, Ingreso } from '../types';

const ing = (id: string, tipoEvento: string, baseImponible: number) => ({ id, tipoEvento, baseImponible }) as Ingreso;
const gev = (ingresoId: string, importe: number) => ({ id: `g${ingresoId}${importe}`, ingresoId, importe, baseImponible: importe }) as GastoEvento;

describe('sublíneas', () => {
  it('cada tipo va a su sublínea', () => {
    expect(['Casino', 'casino ', 'Instalación', 'instalacion', 'Boda', 'Alquiler', '', undefined].map((t) => sublineaDeTipo(t)))
      .toEqual(['casino', 'casino', 'instalaciones', 'instalaciones', 'principal', 'principal', 'principal', 'principal']);
  });
  it('ingresos, gastos de evento y generales repartidos por ingresos', () => {
    const r = resultadosPorSublinea(
      [ing('a', 'Boda', 6000), ing('b', 'Casino', 3000), ing('c', 'Instalación', 1000)],
      [{ baseImponible: 1000 }],
      [gev('a', 500), gev('b', 200), gev('zz', 999)],
    );
    expect(r.map((s) => [s.id, s.eventos, s.ingresos, s.costeEventos, s.generales, s.beneficio])).toEqual([
      ['principal', 1, 6000, 500, 600, 4900],
      ['casino', 1, 3000, 200, 300, 2500],
      ['instalaciones', 1, 1000, 0, 100, 900],
    ]);
    expect(r.reduce((a, s) => a + s.generales, 0)).toBe(1000);
  });
  it('sin ingresos, los generales van a la principal', () => {
    const r = resultadosPorSublinea([], [{ baseImponible: 300 }], []);
    expect(r.map((s) => s.beneficio)).toEqual([-300, 0, 0]);
  });
});
