import { describe, expect, it } from 'vitest';
import { aPagarGasto, aPagarGastoEvento, aplicarDiaDeCobro, elegirDia, elegirEstado, elegirProveedor, importeRetencion, metodoDeCuenta } from './pagoGasto';
import { cajaCalculada, cajaDeSublinea, type CuentaCaja } from './caja';
import { construirMovimientos, construirPendientes } from './movimientos';
import { mapGastoEvento, toDbGastoEvento, type RawGastoEvento } from './dbMap';
import { datosDeFactura } from './facturaEventos';
import type { Cliente, Factura, Gasto, GastoEvento, Ingreso } from '../types';

const HOY = '2026-12-31';
const gasto = (o: Partial<Gasto>) => ({ id: 'g', area: 'montada', fecha: HOY, concepto: 'x', categoria: 'Otros', baseImponible: 100, porcentajeIVA: 21, importeIVA: 21, total: 121, metodoPago: 'transferencia', estadoPago: 'pendiente', ...o }) as Gasto;
const casino = { id: 'c', area: 'montada', concepto: 'Casino Street', cliente: 'Street', tipoEvento: 'Casino', fechaEvento: '2026-12-10', baseImponible: 0, total: 0, estadoPago: 'pendiente', pagosRecibidos: 0 } as unknown as Ingreso;

describe('día de cobro', () => {
  it('manda el día: pendiente hasta que llega y pagado desde entonces', () => {
    const g = gasto({ fechaPago: '2027-01-05' });
    expect(aplicarDiaDeCobro(g, '2027-01-04').estadoPago).toBe('pendiente');
    expect(aplicarDiaDeCobro(g, '2027-01-05').estadoPago).toBe('pagado');
    expect(aplicarDiaDeCobro(gasto({ estadoPago: 'pagado', fechaPago: '2027-01-05' }), HOY).estadoPago).toBe('pendiente');
    expect(aplicarDiaDeCobro(gasto({}), HOY).estadoPago).toBe('pendiente');
    expect(aplicarDiaDeCobro(gasto({ estadoPago: 'pagado' }), HOY).estadoPago).toBe('pagado');
  });
  it('el formulario no deja estado y día contradictorios', () => {
    expect(elegirDia('2027-01-05', HOY)).toEqual({ fechaPago: '2027-01-05', estadoPago: 'pendiente' });
    expect(elegirDia(HOY, HOY).estadoPago).toBe('pagado');
    expect(elegirEstado('pagado', '2027-01-05', HOY).fechaPago).toBe(HOY);
    expect(elegirEstado('pendiente', '2026-12-01', HOY).fechaPago).toBeUndefined();
  });
});

describe('retención', () => {
  it('autónomo: 7 % por defecto sobre la base; empresa: nada', () => {
    const a = elegirProveedor('autonomo');
    expect(a.porcentajeRetencion).toBe(7);
    expect(importeRetencion(a, 100)).toBe(7);
    expect(aPagarGasto(gasto(a))).toBe(114);
    expect(aPagarGasto(gasto({ ...a, porcentajeRetencion: 15 }))).toBe(106);
    expect(aPagarGasto(gasto(elegirProveedor('empresa', 7)))).toBe(121);
    expect(aPagarGastoEvento({ importe: 300, baseImponible: 300, importeIVA: 0, totalConIva: 300, ...a } as GastoEvento)).toBe(279);
  });
  it('se guarda y se lee igual', () => {
    const g = { id: 'e', ingresoId: 'c', area: 'montada', fecha: HOY, concepto: 'x', categoria: 'DJ', importe: 100, createdAt: HOY, estadoPago: 'pagado', fechaPago: HOY, tipoProveedor: 'autonomo', porcentajeRetencion: 7 } as unknown as GastoEvento;
    expect(mapGastoEvento(toDbGastoEvento(g) as RawGastoEvento)).toMatchObject({ fechaPago: HOY, tipoProveedor: 'autonomo', porcentajeRetencion: 7 });
  });
});

describe('caja por apartado', () => {
  const cuentas: CuentaCaja[] = [
    { id: 'rev', nombre: 'Revolut', tipo: 'banco', activa: true, orden: 1, metodos: ['transferencia'], sublinea: 'principal' },
    { id: 'pap', nombre: 'Papel', tipo: 'efectivo', activa: true, orden: 2, metodos: ['efectivo'] },
    { id: 'cas', nombre: 'Revolut Casino', tipo: 'banco', activa: true, orden: 3, metodos: ['transferencia'], sublinea: 'casino' },
  ];
  const saldos = [['rev', 236.7], ['pap', 1500], ['cas', 54.24]].map(([c, i]) => ({ id: `${c}`, cuentaId: `${c}`, fecha: '2026-12-30', importe: Number(i), createdAt: '1' }));
  it('cada pago sale de la cuenta de su apartado, el día que toca y sin la retención', () => {
    const gastos = [gasto({ id: 'a', fechaPago: '2027-01-05', ...elegirProveedor('autonomo') }), gasto({ id: 'p', fechaPago: '2027-01-05', cuentaId: 'pap', metodoPago: 'efectivo' })];
    const gev = [{ id: 'e', ingresoId: 'c', area: 'montada', fecha: '2026-12-10', fechaPago: '2027-01-05', concepto: 'croupier', categoria: 'Otros', importe: 20, baseImponible: 20, metodoPago: 'transferencia', estadoPago: 'pendiente' } as unknown as GastoEvento];
    const est = (hoy: string) => {
      const o = { ingresos: [casino], gastos: gastos.map((g) => aplicarDiaDeCobro(g, hoy)), gastosEvento: gev.map((g) => aplicarDiaDeCobro(g, hoy)) };
      return { e: cajaCalculada(cuentas, saldos, construirMovimientos({ ...o, movimientosSocios: [], socios: [] }), hoy, '2026-12-21'), p: construirPendientes(o) };
    };
    const antes = est('2027-01-04'), llega = est('2027-01-05');
    expect(cajaDeSublinea(antes.e, 'principal').total).toBe(1736.7);
    expect(antes.p.map((x) => [x.origenId, x.fecha, x.total])).toEqual([['e', '2027-01-05', 20], ['a', '2027-01-05', 114], ['p', '2027-01-05', 121]]);
    expect(cajaDeSublinea(llega.e, 'principal').filas.map((f) => f.calculado)).toEqual([122.7, 1379]);
    expect(cajaDeSublinea(llega.e, 'casino').total).toBe(34.24);
    expect(llega.p).toEqual([]);
  });
  it('Papel es efectivo y un banco no', () => {
    expect(metodoDeCuenta({ tipo: 'efectivo' }, 'transferencia')).toEqual({ metodoPago: 'efectivo' });
    expect(metodoDeCuenta({ tipo: 'banco' }, 'efectivo')).toEqual({ metodoPago: 'transferencia' });
    expect(metodoDeCuenta({ tipo: 'banco' }, 'bizum')).toEqual({});
  });
});

it('enlazar una factura rellena número, fecha y cliente de la Base de datos', () => {
  const f = { id: 'f1', numero: '125', cliente: 'STREET SL', concepto: 'Casino', fecha: '2026-12-12', clienteSnapshot: { nifCif: 'B12345678' } } as unknown as Factura;
  const fichas = [{ id: 'k', nombre: 'Street', nifCif: 'B-12345678' }] as unknown as Cliente[];
  expect(datosDeFactura(f, {}, fichas)).toMatchObject({ facturaEmitida: true, sinFactura: false, numeroFactura: '125', fechaFactura: '2026-12-12', clienteId: 'k', cliente: 'Street', concepto: 'Casino' });
  const conNombre = datosDeFactura(f, { cliente: 'Ana', concepto: 'Mío' }, fichas, [{ id: 'f0', numero: '120' }]);
  expect(conNombre.cliente).toBeUndefined(); expect(conNombre.concepto).toBeUndefined(); expect(conNombre.numeroFactura).toBe('120, 125');
});
