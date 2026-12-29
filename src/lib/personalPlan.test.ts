import { describe, expect, it } from 'vitest';
import type { Gasto, Ingreso, MovimientoSocio, Socio } from '../types';
import { ganadoPorMes, mediaMensual, planMes, porCobrar, type DatosNegocio } from './personalPlan';
const ing = (o: Partial<Ingreso>) => ({ id: 'i', area: 'dj', tipoEvento: 'Boda', cliente: 'C', concepto: '', fechaEvento: '2026-12-10', baseImponible: 1000, porcentajeIVA: 21, importeIVA: 210, total: 1210, estadoPago: 'pagado', pagosRecibidos: 1210, fechaPago: '2026-11-05', ...o }) as Ingreso;
const vacio: DatosNegocio = { ingresos: [], gastos: [], gastosEvento: [], socios: [{ id: 'j', nombre: 'Julia' }, { id: 'r', nombre: 'Rodrigo' }] as Socio[], movimientos: [] };
describe('Plan personal', () => {
  it('Cuenta el cobro sin IVA y en el mes en que entró', () => {
    const [n, d] = ganadoPorMes({ ...vacio, ingresos: [ing({})] }, ['2026-11', '2026-12']);
    expect(n.dj).toBe(1000); expect(d.dj).toBe(0);
  });
  it('De La Montada solo suma lo cobrado por Julia, no los ingresos de la empresa', () => {
    const mov = (socioId: string) => ({ id: socioId, socioId, fecha: '2026-11-02', tipo: 'reparto_beneficio_cobrado', cantidad: 300 }) as MovimientoSocio;
    const g = { area: 'montada', fecha: '2026-11-03', baseImponible: 150, estadoPago: 'pagado', socioId: 'j' } as Gasto;
    const [n] = ganadoPorMes({ ...vacio, ingresos: [ing({ area: 'montada' })], gastos: [g], movimientos: [mov('j'), mov('r')] }, ['2026-11']);
    expect(n).toMatchObject({ dj: 0, montada: 450, neto: 450 });
  });
  it('La media incluye los meses flojos desde el primer cobro', () => {
    expect(mediaMensual({ ...vacio, ingresos: [ing({ fechaPago: '2026-09-05' })] }, '2026-12-29')).toEqual({ meses: 3, media: 333.33 });
    expect(mediaMensual(vacio, '2026-12-29')).toEqual({ meses: 0, media: 0 });
  });
  it('Reparte: impuestos, ahorro y lo que queda para gastar', () => {
    expect(planMes(2000, { impuestosPct: 20, ahorroPct: 20 }, 280, '2026-12-22')).toEqual({ impuestos: 400, ahorro: 320, gastar: 1280, queda: 1000, dias: 10, alDia: 100 });
    expect(planMes(-50, { impuestosPct: 20, ahorroPct: 20 }, 10, '2026-12-31')).toMatchObject({ gastar: 0, queda: -10, alDia: 0 });
  });
  it('Lo pendiente: marca lo retrasado y no cuenta cancelados ni La Montada', () => {
    const p = { estadoPago: 'pendiente' as const, pagosRecibidos: 0, fechaPago: undefined };
    const xs = porCobrar([ing({ ...p, id: 'a' }), ing({ ...p, id: 'b', fechaCobroPrevista: '2027-01-15' }), ing({ id: 'c', estadoPago: 'cancelado' }), ing({ ...p, id: 'd', area: 'montada' })], '2026-12-29');
    expect(xs.map((x) => [x.id, x.importe, x.retrasado])).toEqual([['a', 1210, true], ['b', 1210, false]]);
  });
});
