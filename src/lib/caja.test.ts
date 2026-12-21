import { describe, expect, it } from 'vitest';
import { estadoCaja, diasEntre, validarSaldo, ordenarSaldos, mapSaldo, toDbSaldo, type CuentaCaja, type SaldoCaja } from './caja';

const cuentas: CuentaCaja[] = [
  { id: 'r', nombre: 'Revolut', tipo: 'banco', activa: true, orden: 1, metodos: [] },
  { id: 'b', nombre: 'BBVA', tipo: 'banco', activa: true, orden: 2, metodos: [] },
  { id: 'e', nombre: 'Efectivo', tipo: 'efectivo', activa: true, orden: 3, metodos: [] },
  { id: 'x', nombre: 'Vieja', tipo: 'banco', activa: false, orden: 4, metodos: [] },
];
const s = (id: string, cuentaId: string, fecha: string, importe: number, createdAt = `${fecha}T10:00`): SaldoCaja => ({ id, cuentaId, fecha, importe, createdAt });

describe('caja en cuentas', () => {
  it('usa el último saldo de cada cuenta y avisa de las que llevan más de 7 días', () => {
    const r = estadoCaja(cuentas, [
      s('1', 'r', '2026-12-01', 1000), s('2', 'r', '2026-12-07', 1500.5),
      s('3', 'b', '2026-11-28', 3000), s('4', 'x', '2026-12-08', 99999),
    ], '2026-12-08');
    expect(r.filas.map((f) => [f.cuenta.nombre, f.ultimo?.importe ?? null, f.dias])).toEqual([['Revolut', 1500.5, 1], ['BBVA', 3000, 10], ['Efectivo', null, null]]);
    expect([r.total, r.banco, r.efectivo, r.ultimoApunte]).toEqual([4500.5, 4500.5, 0, '2026-12-07']);
    expect(r.avisos).toEqual(['BBVA', 'Efectivo']);
  });
  it('justo 7 días no avisa; 8 sí', () => {
    expect(estadoCaja(cuentas.slice(0, 1), [s('1', 'r', '2026-12-01', 1)], '2026-12-08').avisos).toEqual([]);
    expect(estadoCaja(cuentas.slice(0, 1), [s('1', 'r', '2026-12-01', 1)], '2026-12-09').avisos).toEqual(['Revolut']);
  });
  it('dos apuntes el mismo día: vale el último que se apuntó', () => {
    expect(ordenarSaldos([s('a', 'r', '2026-12-01', 1, '2026-12-01T09:00'), s('b', 'r', '2026-12-01', 2, '2026-12-01T18:00')])[0].id).toBe('b');
  });
  it('días entre fechas sin problemas de horario', () => {
    expect(diasEntre('2026-03-28', '2026-03-30')).toBe(2);
    expect(diasEntre('2026-10-24', '2026-10-26')).toBe(2);
  });
  it('valida el apunte', () => {
    const e = { cuentaId: 'r', fecha: '2026-12-08', importe: 10, nota: '' };
    expect(validarSaldo(e, cuentas, '2026-12-08')).toBeNull();
    expect(validarSaldo({ ...e, cuentaId: '?' }, cuentas, '2026-12-08')).toMatch(/cuenta/);
    expect(validarSaldo({ ...e, fecha: '2026-12-09' }, cuentas, '2026-12-08')).toMatch(/futura/);
    expect(validarSaldo({ ...e, importe: undefined }, cuentas, '2026-12-08')).toMatch(/importe/);
    expect(validarSaldo({ ...e, importe: -50 }, cuentas, '2026-12-08')).toBeNull(); // una cuenta puede estar en negativo
  });
  it('ida y vuelta con la base de datos', () => {
    expect(toDbSaldo({ cuentaId: 'r', fecha: '2026-12-08', importe: 10.005, nota: '  ' })).toEqual({ cuenta_id: 'r', fecha: '2026-12-08', importe: 10.01, nota: null });
    expect(mapSaldo({ id: '1', cuenta_id: 'r', fecha: '2026-12-08', importe: '1500.50', nota: null, created_by: null, created_at: 'x' }).importe).toBe(1500.5);
  });
});
