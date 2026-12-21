import { describe, expect, it } from 'vitest';
import { cajaCalculada, comprobarApunte, cuentaDeMovimiento, type CuentaCaja, type SaldoCaja } from './caja';
import { construirMovimientos, type Movimiento } from './movimientos';
import { soundTrimestres } from './resultados';
import type { Equipo } from '../types';

const cuentas: CuentaCaja[] = [
  { id: 'cx', nombre: 'CaixaBank', tipo: 'banco', activa: true, orden: 1, metodos: ['transferencia', 'tarjeta', 'bizum'] },
  { id: 'ef', nombre: 'Efectivo', tipo: 'efectivo', activa: true, orden: 3, metodos: ['efectivo'] },
];
const s = (id: string, cuentaId: string, fecha: string, importe: number): SaldoCaja => ({ id, cuentaId, fecha, importe, createdAt: `${fecha}T10:00` });
const mv = (id: string, fecha: string, tipo: 'Entrada' | 'Salida', total: number, o: Partial<Movimiento> = {}): Movimiento =>
  ({ id, fecha, tipo, total, base: total, iva: 0, origen: 'gasto_general', origenId: id, concepto: id, ...o });

describe('caja calculada', () => {
  const saldos = [s('a', 'cx', '2026-12-21', 1000), s('b', 'ef', '2026-12-21', 200)];
  const movs = [
    mv('antes', '2026-12-20', 'Salida', 999, { metodo: 'transferencia' }),
    mv('mismo-dia', '2026-12-21', 'Salida', 50, { metodo: 'transferencia' }),
    mv('cobro', '2026-12-22', 'Entrada', 300, { metodo: 'bizum' }),
    mv('pago-ef', '2026-12-23', 'Salida', 40, { metodo: 'efectivo' }),
    mv('con-cuenta', '2026-12-23', 'Salida', 10, { metodo: 'efectivo', cuentaId: 'cx' }),
    mv('futuro', '2026-12-30', 'Salida', 500, { metodo: 'transferencia' }),
    mv('sin', '2026-12-24', 'Salida', 7, { metodo: 'cheque' }),
  ];
  it('sin activar es el último saldo apuntado', () => {
    const e = cajaCalculada(cuentas, saldos, movs, '2026-12-25', null);
    expect(e.activa).toBe(false); expect(e.total).toBe(1200);
  });
  it('suma cobros y resta pagos posteriores al saldo real, sin lo anterior ni lo futuro', () => {
    const e = cajaCalculada(cuentas, saldos, movs, '2026-12-25', '2026-12-21');
    expect(e.filas.find((f) => f.cuenta.id === 'cx')!.calculado).toBe(1290);
    expect(e.filas.find((f) => f.cuenta.id === 'ef')!.calculado).toBe(160);
    expect(e.total).toBe(1450); expect(e.banco).toBe(1290); expect(e.efectivo).toBe(160);
    expect(e.sinCuenta.map((m) => m.id)).toEqual(['sin']);
  });
  it('lo futuro cuenta cuando llega la fecha', () => {
    expect(cajaCalculada(cuentas, saldos, movs, '2026-12-30', '2026-12-21').filas[0].calculado).toBe(790);
  });
  it('un saldo real nuevo es el nuevo punto de partida y se mide el descuadre', () => {
    const e = cajaCalculada(cuentas, [...saldos, s('c', 'cx', '2026-12-24', 1200)], movs, '2026-12-25', '2026-12-21');
    const f = e.filas[0];
    expect(f.calculado).toBe(1200); expect(f.descuadre).toBe(-90); expect(f.descuadrada).toBe(true);
    expect(e.descuadres).toEqual(['CaixaBank']);
  });
  it('comprueba un apunte con los movimientos desde el último', () => {
    const f = cajaCalculada(cuentas, saldos, movs, '2026-12-25', '2026-12-21').filas[0];
    const p = comprobarApunte(f, '2026-12-23');
    expect(p.calculado).toBe(1290); expect(p.movimientos.map((m) => m.id)).toEqual(['cobro', 'con-cuenta']);
  });
  it('avisa de más de 7 días sin saldo real', () => {
    expect(cajaCalculada(cuentas, saldos, [], '2026-12-29', '2026-12-21').avisos).toEqual(['CaixaBank', 'Efectivo']);
    expect(cajaCalculada(cuentas, saldos, [], '2026-12-28', '2026-12-21').avisos).toEqual([]);
  });
  it('cuenta por método solo si no tiene cuenta propia', () => {
    expect(cuentaDeMovimiento({ metodo: 'efectivo' }, cuentas)).toBe('ef');
    expect(cuentaDeMovimiento({ metodo: 'efectivo', cuentaId: 'cx' }, cuentas)).toBe('cx');
    expect(cuentaDeMovimiento({ metodo: 'cheque' }, cuentas)).toBeUndefined();
  });
});

const eq = (o: Partial<Equipo>): Equipo => ({ id: 'e', area: 'montada', nombre: 'Foco', categoria: 'Iluminación', baseImponible: 100, porcentajeIVA: 21, importeIVA: 21, total: 121, fechaCompra: '2026-12-22', facturaRecibida: true, createdAt: '', cantidad: 2, ...o } as Equipo);
describe('inversiones en caja y en el 303', () => {
  it('solo las compras marcadas salen de caja, por cantidad', () => {
    const ms = construirMovimientos({ ingresos: [], gastos: [], gastosEvento: [], movimientosSocios: [], socios: [], equipo: [eq({ enCaja: true, formaPago: 'transferencia' }), eq({ id: 'viejo' })] });
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ origen: 'inversion', tipo: 'Salida', total: 242, base: 200, iva: 42, metodo: 'transferencia' });
  });
  it('su IVA va al trimestre de la compra si está marcada para el 303', () => {
    const ts = soundTrimestres([], [], [], [], 2026, {}, [eq({ iva303: true }), eq({ id: 'no' })]);
    expect(ts[3].soportado).toBe(42); expect(ts[3].ivaInversiones).toBe(42); expect(ts[3].aPagar).toBe(-42);
  });
});
