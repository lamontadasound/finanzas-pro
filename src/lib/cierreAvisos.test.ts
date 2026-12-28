import { describe, expect, it } from 'vitest';
import { faltasParaCerrar, pendientesDeCompletar } from './cierreEvento';
import { calcularAvisos, agruparAvisos } from './avisos';
import type { Gasto, GastoEvento, Ingreso } from '../types';
const n = (xs: string[]) => xs.map((x) => x.replace(/[\u00a0\u202f]/g, ' '));

const ev = (x: Partial<Ingreso> = {}) => ({
  id: 'e1', area: 'montada', concepto: 'Boda', cliente: 'Ana', tipoEvento: 'Boda', fechaEvento: '2026-11-01',
  baseImponible: 1000, porcentajeIVA: 21, importeIVA: 210, total: 1210,
  metodoPago: 'transferencia', estadoPago: 'pagado', pagosRecibidos: 1210, fechaPago: '2026-11-02', facturaEmitida: true, ...x,
}) as Ingreso;
const g = (x: Partial<GastoEvento> = {}) => ({ id: 'g1', ingresoId: 'e1', area: 'montada', fecha: '2026-11-01', concepto: 'DJ', importe: 100, porcentajeIVA: 21, estadoPago: 'pagado', ...x }) as GastoEvento;
const R = { rutaEventos: '/e', rutaGastos: '/g', rutaGastosEvento: '/ge', rutaPagos: '/p' };

describe('cierre de eventos', () => {
  it('se puede cerrar cuando está todo cobrado, aunque falten la factura o el método', () => {
    expect(faltasParaCerrar(ev())).toEqual([]);
    expect(faltasParaCerrar(ev({ metodoPago: undefined as never, facturaEmitida: false }))).toEqual([]);
  });
  it('no se puede cerrar sin importe o con dinero por cobrar', () => {
    expect(faltasParaCerrar(ev({ total: 0, baseImponible: 0, pagosRecibidos: 0, estadoPago: 'pendiente' }))).toEqual(['Importe a 0']);
    expect(n(faltasParaCerrar(ev({ estadoPago: 'parcial', pagosRecibidos: 500 })))).toEqual(['Faltan 710,00 € por cobrar']);
  });
  it('lo que queda sin completar se avisa aparte', () => {
    const p = (...x: Parameters<typeof pendientesDeCompletar>) => pendientesDeCompletar(...x).map((f) => f.texto);
    expect(p(ev(), [g({ porcentajeIVA: 0 })], 1)).toEqual([]);
    expect(p(ev({ sinFactura: true, motivoSinFactura: 'Particular' }), [], 0)).toEqual([]);
    expect(p(ev({ fechaPago: undefined }), [g({ porcentajeIVA: undefined }), g({ id: 'g2', estadoPago: undefined })], 0)).toEqual([
      'Un cobro sin fecha', '2 gastos sin fecha, importe, IVA o estado de pago', 'Falta la factura (o marcar «No factura» con motivo)']);
    expect(p(ev({ sinFactura: true }), [], 0)).toContain('Falta el motivo de «No factura»');
    expect(p(ev({ metodoPago: undefined as never }), [], 1)).toEqual(['Un cobro sin método de pago']);
  });
});

describe('avisos', () => {
  it('detecta cada tipo de aviso', () => {
    const a = calcularAvisos({
      ...R, hoy: '2026-12-09',
      ingresos: [
        ev({ id: 'venc', estadoPago: 'parcial', pagosRecibidos: 210, fechaEvento: '2026-11-29' }),
        ev({ id: 'cero', total: 0, baseImponible: 0, pagosRecibidos: 0, estadoPago: 'pendiente', fechaEvento: '2027-01-10' }),
        ev({ id: 'fut', fechaPago: '2026-12-20', fechaEvento: '2026-12-05', estadoCierre: 'cerrado' }),
        ev({ id: 'cerrado', estadoCierre: 'cerrado' }),
        ev({ id: 'presu', estadoPago: 'presupuesto', total: 0 }),
      ],
      gastos: [{ id: 'gg', concepto: 'Seguro', fecha: '2026-11-20', estadoPago: 'pendiente', total: 300 } as Gasto, { id: 'gn', concepto: 'Nuevo', fecha: '2026-12-01', estadoPago: 'pendiente', total: 1 } as Gasto],
      gastosEvento: [g({ id: 'gev', estadoPago: 'pendiente', fecha: '2026-10-01' })],
    });
    const por = Object.fromEntries(agruparAvisos(a).map((x) => [x.tipo, x.avisos.map((y) => y.id)]));
    expect(por).toEqual({
      cobro_vencido: ['venc'],
      gasto_pendiente: ['gev', 'gg'],
      importe_cero: ['cero'],
      cobro_fecha: ['fut:pago'],
      evento_abierto: ['venc'],
    });
    expect(n([a.find((x) => x.tipo === 'cobro_vencido')!.detalle])[0]).toBe('1.000,00 € pendiente · 10 días de retraso');
  });
  it('un evento abierto avisa a partir del día 3', () => {
    expect(calcularAvisos({ ...R, hoy: '2026-12-09', ingresos: [ev({ fechaEvento: '2026-12-07' })], gastos: [], gastosEvento: [] }).map((x) => x.tipo)).toEqual([]);
    expect(calcularAvisos({ ...R, hoy: '2026-12-09', ingresos: [ev({ fechaEvento: '2026-12-06' })], gastos: [], gastosEvento: [] }).map((x) => x.tipo)).toEqual(['evento_abierto']);
  });
});

import { faltasDetalladas, recordatoriosCierre, clasificarCierre, gastoCompleto } from './cierreEvento';
import { diasEntre } from './caja';
describe('cierre: Sin IVA, campos y recordatorios', () => {
  it('«Sin IVA» cuenta como IVA indicado; sin elegir, falta', () => {
    expect(gastoCompleto(g({ porcentajeIVA: undefined, sinIva: true }))).toBe(true);
    expect(gastoCompleto(g({ porcentajeIVA: undefined }))).toBe(false);
    expect(pendientesDeCompletar(ev(), [g({ porcentajeIVA: undefined, id: 'gx' })], 1)).toEqual([{ texto: 'Un gasto sin fecha, importe, IVA o estado de pago', campo: 'gastos', gastoId: 'gx' }]);
  });
  it('cada falta dice a qué campo llevar', () => {
    expect(faltasDetalladas(ev({ total: 0, baseImponible: 0, pagosRecibidos: 0, estadoPago: 'pendiente' })).map((f) => f.campo)).toEqual(['importe']);
  });
  it('recordatorios: al responsable desde el día 3 cada 3 días; a Julia desde el 15; sin responsable, a Julia', () => {
    const base = { hoy: '2026-12-14', dias: diasEntre };
    const evs = [ev({ id: 'a', fechaEvento: '2026-12-11', responsableSocioId: 'marco' }), ev({ id: 'b', fechaEvento: '2026-12-12', responsableSocioId: 'marco' }),
      ev({ id: 'c', fechaEvento: '2026-11-20', responsableSocioId: 'marco' }), ev({ id: 'd', fechaEvento: '2026-12-05' }), ev({ id: 'e', fechaEvento: '2026-11-01', responsableSocioId: 'marco', estadoCierre: 'cerrado' })];
    const marco = recordatoriosCierre({ ...base, ingresos: evs, socioUsuario: 'marco', esJulia: false });
    expect(marco.map((r) => [r.ingreso.id, r.dias, r.numero])).toEqual([['c', 24, 8], ['a', 3, 1]]);
    const julia = recordatoriosCierre({ ...base, ingresos: evs, socioUsuario: 'julia', esJulia: true });
    expect(julia.map((r) => [r.ingreso.id, r.motivo])).toEqual([['c', 'julia'], ['d', 'sin_responsable']]);
  });
  it('cierre en bloque separa los que se pueden cerrar', () => {
    const r = clasificarCierre([ev({ id: 'ok' }), ev({ id: 'no', total: 0, baseImponible: 0, pagosRecibidos: 0, estadoPago: 'pendiente' }), ev({ id: 'ya', estadoCierre: 'cerrado' })]);
    expect([r.listos.map((i) => i.id), r.noListos.map((x) => x.ingreso.id)]).toEqual([['ok'], ['no']]);
  });
});
