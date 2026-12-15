import { describe, expect, it } from 'vitest';
import { trimestre, trimestreDe, porcentajesVigentes, calcularReparto, calcularAnio, asignacionesDe, validarRegistro, type PorcentajeSublinea } from './repartoTrimestre';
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
      ingresos: [ing('a', 'Boda', '2026-10-10', 10000), ing('b', 'Casino', '2026-11-05', 5000), ing('c', 'Boda', '2025-09-30', 99999)],
      generales: [{ fecha: '2026-11-01', baseImponible: 1500 } as Gasto, { fecha: '2025-07-01', baseImponible: 777 } as Gasto],
      gastosEvento: [{ ingresoId: 'a', importe: 2000, baseImponible: 2000 } as GastoEvento],
      socios: S, porcentajes: pcts,
      movimientos: [
        { socioId: 'j', tipo: 'reparto_beneficio_cobrado', fecha: '2026-11-20', cantidad: 1000, concepto: 'algo' },
        { socioId: 'm', tipo: 'reparto_beneficio_cobrado', fecha: '2027-01-10', cantidad: 300, concepto: 'Reparto T4 2026' },
        { socioId: 'r', tipo: 'aportacion_personal', fecha: '2026-11-20', cantidad: 5000, concepto: '' },
      ] as MovimientoSocio[],
      saldoCaja: 20000, colchon: 5000,
    });
    // generales 1500 repartidos 10000:5000 → 7000 + 4500; por ahora todo se reparte como Audiovisual
    expect(r.sublineas.map((s) => [s.id, s.beneficio])).toEqual([['principal', 11500], ['casino', 0], ['instalaciones', 0]]);
    const f = Object.fromEntries(r.filas.map((x) => [x.socio.nombre, [x.corresponde, x.retirado, x.pendiente]]));
    expect(f).toEqual({ Julia: [5750, 1000, 4750], Rodrigo: [2300, 0, 2300], Edu: [2300, 0, 2300], Marco: [1150, 300, 850] });
    expect([r.beneficio, r.pendienteTotal, r.maximo, r.cabe]).toEqual([11500, 10200, 15000, true]);
    expect(r.sumaPct).toEqual({ principal: 100, casino: 100, instalaciones: 100 });
  });
  it('arrastra lo retirado de más a los trimestres siguientes', () => {
    const base = { year: 2026, ingresos: [ing('a', 'Boda', '2026-08-10', 1000), ing('b', 'Boda', '2026-11-10', 10000)], generales: [], gastosEvento: [], socios: S, porcentajes: pcts, saldoCaja: 50000, colchon: 0 };
    // Rodrigo (20 % de Audiovisual): T3 le tocan 200 y retira 1.000 → 800 de más; T4 le tocan 2.000.
    const movimientos = [{ id: 'x', socioId: 'r', tipo: 'reparto_beneficio_cobrado', fecha: '2026-09-15', cantidad: 1000, concepto: 'Reparto' }] as MovimientoSocio[];
    const t4 = calcularReparto({ ...base, q: 4, movimientos }).filas.find((f) => f.socio.id === 'r')!;
    expect([t4.corresponde, t4.retirado, t4.arrastre, t4.acumulado, t4.pendiente]).toEqual([2000, 0, -800, 1200, 1200]);
    const t3 = calcularReparto({ ...base, q: 3, movimientos }).filas.find((f) => f.socio.id === 'r')!;
    expect([t3.acumulado, t3.pendiente]).toEqual([-800, 0]);
    const anio = calcularAnio({ ...base, movimientos });
    expect(anio.beneficio).toBe(11000);
    expect(anio.totales.tocaTotal).toBe(11000);
    expect(anio.totales.pendiente).toBe(10000);
    expect(anio.filas.find((f) => f.socio.id === 'r')!.porTrimestre.map((q) => q.acumulado)).toEqual([0, 0, -800, 1200]);
  });
  it('un reparto dividido entre trimestres y sublíneas cuenta en cada uno', () => {
    const m = { id: 'h', socioId: 'r', tipo: 'reparto_beneficio_cobrado', fecha: '2026-09-15', cantidad: 3800, concepto: 'Reparto Rodrigo hasta Septiembre 2026' } as MovimientoSocio;
    expect(asignacionesDe(m, [])).toEqual([{ movimientoId: 'h', anio: 2026, trimestre: 3, sublinea: null, importe: 3800 }]);
    const asignaciones = [
      { movimientoId: 'h', anio: 2026, trimestre: 1 as const, sublinea: 'principal' as const, importe: 1000 },
      { movimientoId: 'h', anio: 2026, trimestre: 2 as const, sublinea: 'casino' as const, importe: 1300 },
      { movimientoId: 'h', anio: 2026, trimestre: 3 as const, sublinea: null, importe: 1500 },
    ];
    const anio = calcularAnio({ year: 2026, ingresos: [], generales: [], gastosEvento: [], socios: S, porcentajes: pcts, movimientos: [m], saldoCaja: 0, colchon: 0, asignaciones });
    const r = anio.filas.find((f) => f.socio.id === 'r')!;
    expect(r.retirado).toEqual({ principal: 1000, casino: 1300, instalaciones: 0, sin: 1500 });
    expect(r.porTrimestre.map((q) => q.retirado)).toEqual([1000, 1300, 1500, 0]);
  });
  it('en 2026 todo va a la deuda y desde 2027 solo se reparte lo que sobra de pagarla', () => {
    const base = { generales: [], gastosEvento: [], socios: S, porcentajes: pcts, saldoCaja: 50000, colchon: 0,
      ingresos: [ing('a', 'Boda', '2026-11-10', 10000), ing('b', 'Boda', '2027-02-10', 3000), ing('c', 'Boda', '2027-05-10', 4000)],
      movimientos: [{ id: 'x', socioId: 'r', tipo: 'reparto_beneficio_cobrado', fecha: '2026-11-15', cantidad: 1000, concepto: 'Reparto' }] as MovimientoSocio[] };
    const a26 = calcularAnio({ ...base, year: 2026, deuda: 5000 });
    expect([a26.beneficio, a26.aDeuda, a26.totales.tocaTotal, a26.totales.retiradoTotal, a26.totales.pendiente, a26.deudaRestante]).toEqual([10000, 10000, 0, 1000, 0, 5000]);
    const t1 = calcularReparto({ ...base, year: 2027, q: 1, deuda: 5000 }), t2 = calcularReparto({ ...base, year: 2027, q: 2, deuda: 5000 });
    expect([t1.repartible, t1.deudaRestante, t1.pendienteTotal]).toEqual([0, 2000, 0]);
    expect([t2.repartible, t2.aDeuda, t2.deudaRestante]).toEqual([2000, 2000, 0]);
    expect(Object.fromEntries(t2.filas.map((f) => [f.socio.nombre, f.pendiente]))).toEqual({ Julia: 1000, Rodrigo: 400, Edu: 400, Marco: 200 });
    expect(calcularAnio({ ...base, year: 2027, deuda: 5000 }).totales.tocaTotal).toBe(2000);
    expect(calcularReparto({ ...base, year: 2027, q: 2, deuda: null }).pendienteTotal).toBe(0); // sin indicar la deuda no se reparte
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
