import { describe, expect, it } from 'vitest';
import { trimestre, trimestreDe, porcentajesVigentes, calcularReparto, validarRegistro, type PorcentajeSublinea } from './repartoTrimestre';
import type { Gasto, GastoEvento, Ingreso, MovimientoSocio, Socio } from '../types';

const socio = (id: string, nombre: string) => ({ id, nombre, porcentaje: 0, activo: true, lineaNegocio: 'montada_sound', createdAt: '' }) as Socio;
const S = [socio('j', 'Julia'), socio('r', 'Rodrigo'), socio('e', 'Edu'), socio('m', 'Marco')];
const P = (sub: PorcentajeSublinea['sublinea'], o: Record<string, number>, desde = '2026-01-01') => Object.entries(o).map(([socioId, porcentaje]) => ({ sublinea: sub, socioId, porcentaje, desde }));
const pcts = [...P('principal', { j: 50, r: 20, e: 20, m: 10 }), ...P('casino', { m: 40, j: 30, r: 20, e: 10 }), ...P('instalaciones', { m: 40, j: 30, e: 20, r: 10 })];
const ing = (id: string, tipoEvento: string, fechaEvento: string, baseImponible: number) => ({ id, tipoEvento, fechaEvento, baseImponible, estadoPago: 'pagado' }) as Ingreso;

describe('reparto del trimestre', () => {
  it('fechas de cada trimestre', () => {
    expect(trimestre(2026, 1)).toEqual({ inicio: '2026-01-01', fin: '2026-03-31', etiqueta: 'T1 2026' });
    expect(trimestre(2028, 1).fin).toBe('2028-03-31');
    expect(trimestre(2026, 4)).toEqual({ inicio: '2026-10-01', fin: '2026-12-31', etiqueta: 'T4 2026' });
    expect(trimestreDe('2026-08-15')).toEqual({ year: 2026, q: 3 });
  });
  it('porcentajes vigentes según la fecha desde', () => {
    const v = porcentajesVigentes([...pcts, ...P('principal', { j: 40, r: 30, e: 20, m: 10 }, '2026-07-01')], '2026-06-30');
    expect(v.principal.get('j')).toBe(50);
    expect(porcentajesVigentes([...pcts, ...P('principal', { j: 40, r: 30, e: 20, m: 10 }, '2026-07-01')], '2026-09-30').principal.get('j')).toBe(40);
  });
  it('beneficio por sublínea, lo que toca a cada socio, lo retirado y lo pendiente', () => {
    const r = calcularReparto({
      year: 2026, q: 4,
      ingresos: [ing('a', 'Boda', '2026-10-10', 10000), ing('b', 'Casino', '2026-11-05', 5000), ing('c', 'Boda', '2026-09-30', 99999)],
      generales: [{ fecha: '2026-11-01', baseImponible: 1500 } as Gasto, { fecha: '2026-07-01', baseImponible: 777 } as Gasto],
      gastosEvento: [{ ingresoId: 'a', importe: 2000, baseImponible: 2000 } as GastoEvento],
      socios: S, porcentajes: pcts,
      movimientos: [
        { socioId: 'j', tipo: 'reparto_beneficio_cobrado', fecha: '2026-11-20', cantidad: 1000, concepto: 'algo' },
        { socioId: 'm', tipo: 'reparto_beneficio_cobrado', fecha: '2027-01-10', cantidad: 300, concepto: 'Reparto T4 2026' },
        { socioId: 'r', tipo: 'aportacion_personal', fecha: '2026-11-20', cantidad: 5000, concepto: '' },
      ] as MovimientoSocio[],
      saldoCaja: 20000, colchon: 5000,
    });
    // generales 1500 repartidos 10000:5000 → 1000 / 500
    expect(r.sublineas.map((s) => [s.id, s.beneficio])).toEqual([['principal', 7000], ['casino', 4500], ['instalaciones', 0]]);
    const f = Object.fromEntries(r.filas.map((x) => [x.socio.nombre, [x.corresponde, x.retirado, x.pendiente]]));
    expect(f).toEqual({ Julia: [4850, 1000, 3850], Rodrigo: [2300, 0, 2300], Edu: [1850, 0, 1850], Marco: [2500, 300, 2200] });
    expect([r.beneficio, r.pendienteTotal, r.maximo, r.cabe]).toEqual([11500, 10200, 15000, true]);
    expect(r.sumaPct).toEqual({ principal: 100, casino: 100, instalaciones: 100 });
  });
  it('sin saldo en caja no se puede repartir', () => {
    const r = calcularReparto({ year: 2026, q: 4, ingresos: [ing('a', 'Boda', '2026-10-10', 1000)], generales: [], gastosEvento: [], socios: S, porcentajes: pcts, movimientos: [], saldoCaja: null, colchon: 5000 });
    expect([r.maximo, r.cabe]).toEqual([0, false]);
  });
  it('valida lo que se registra', () => {
    expect(validarRegistro({ j: 100, r: 50 }, 200)).toBeNull();
    expect(validarRegistro({ j: 100, r: 150 }, 200)).toMatch(/máximo/);
    expect(validarRegistro({ j: 0 }, 200)).toMatch(/nada/);
    expect(validarRegistro({ j: -5 }, 200)).toMatch(/negativos/);
  });
});
