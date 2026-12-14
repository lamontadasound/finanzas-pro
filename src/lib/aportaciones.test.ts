import { describe, expect, it } from 'vitest';
import { sinCapital, ivaFacturasDeCapital, ingresosDeCapital } from './aportaciones';
import { construirMovimientos } from './movimientos';
import { soundResults } from './resultados';
import type { Factura, Ingreso, MovimientoSocio } from '../types';

const mov = (x: Partial<MovimientoSocio>) => ({ id: 'm', socioId: 'edu', fecha: '2026-12-04', tipo: 'aportacion_personal', cantidad: 17600, concepto: 'Aportación', createdAt: '', ...x }) as MovimientoSocio;
const f119 = { id: 'f119', numero: '119', tipo: 'emitida', estado: 'emitida', cliente: 'INTEGRACION DIGITAL Y EVENTOS SL', fecha: '2026-12-04', baseImponible: 17600, importeIVA: 3696, total: 21296 } as Factura;
const ing = (id: string, base: number) => ({ id, area: 'montada', lineaNegocio: 'montada_sound', concepto: id, cliente: 'X', tipoEvento: 'Boda', fechaEvento: '2026-12-01', baseImponible: base, porcentajeIVA: 21, importeIVA: base * 0.21, total: base * 1.21, metodoPago: 'transferencia', estadoPago: 'pagado', pagosRecibidos: base * 1.21, fechaPago: '2026-12-02' }) as Ingreso;

describe('aportaciones de capital', () => {
  it('un ingreso ligado a una aportación no es ingreso del negocio', () => {
    const movs = [mov({ ingresoId: 'cap' })];
    expect(sinCapital([ing('cap', 17600), ing('boda', 1000)], movs).map((i) => i.id)).toEqual(['boda']);
    const r = soundResults([ing('cap', 17600), ing('boda', 1000)], [], [], '2026', { movimientos: movs });
    expect([r.income, r.outputVat]).toEqual([1000, 210]);
  });
  it('el IVA de la factura de capital sí cuenta en el IVA', () => {
    const movs = [mov({ facturaId: 'f119' })];
    expect(ivaFacturasDeCapital([f119], movs, (d) => d.startsWith('2026-12'), new Set())).toBe(3696);
    expect(ivaFacturasDeCapital([f119], movs, (d) => d.startsWith('2026-11'), new Set())).toBe(0);
    const r = soundResults([ing('boda', 1000)], [], [], '2026', { movimientos: movs, facturas: [f119] });
    expect([r.income, r.outputVat]).toEqual([1000, 3906]);
  });
  it('no cuenta dos veces si la factura también está como ingreso ligado', () => {
    const movs = [mov({ facturaId: 'f119', ingresoId: 'cap' })];
    expect(ingresosDeCapital(movs).has('cap')).toBe(true);
    // El ingreso no cuenta, pero su IVA llega por la factura (una sola vez).
    const r = soundResults([ing('cap', 17600)], [], [], '2026', { movimientos: movs, facturas: [{ ...f119, ingresoId: 'cap' }] });
    expect([r.income, r.outputVat]).toEqual([0, 3696]);
  });
  it('en Movimientos: sin efecto en caja no sale; la de la factura entra con su IVA; la del ingreso no se repite', () => {
    const m = construirMovimientos({
      ingresos: [], gastos: [], gastosEvento: [], socios: [], facturas: [f119],
      movimientosSocios: [mov({ id: 'a', facturaId: 'f119' }), mov({ id: 'b', cantidad: 1000, sinEfectoCaja: true }), mov({ id: 'c', cantidad: 500, ingresoId: 'x' })],
    });
    expect(m.map((x) => [x.id, x.base, x.iva, x.total])).toEqual([['soc:a', 17600, 3696, 21296]]);
  });
});
