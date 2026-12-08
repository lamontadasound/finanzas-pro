// Caja de La Montada: cuentas (banco o efectivo) y los saldos que se van
// apuntando en cada una. Lo que vale es el último saldo de cada cuenta.
// Todo vive en la base de datos (tablas cuentas_caja y saldos_caja).
export interface CuentaCaja { id: string; nombre: string; tipo: 'banco' | 'efectivo'; iban?: string; activa: boolean; orden: number }
export interface SaldoCaja { id: string; cuentaId: string; fecha: string; importe: number; nota?: string; createdBy?: string; createdAt: string }

export type RawCuenta = { id: string; nombre: string; tipo: string; iban: string | null; activa: boolean; orden: number };
export type RawSaldo = { id: string; cuenta_id: string; fecha: string; importe: number | string; nota: string | null; created_by: string | null; created_at: string };

const r2 = (x: number | string | null | undefined) => Math.round((Number(x) || 0) * 100) / 100 || 0;
export const mapCuenta = (r: RawCuenta): CuentaCaja => ({ id: r.id, nombre: r.nombre, tipo: r.tipo === 'efectivo' ? 'efectivo' : 'banco', iban: r.iban ?? undefined, activa: r.activa, orden: r.orden });
export const mapSaldo = (r: RawSaldo): SaldoCaja => ({ id: r.id, cuentaId: r.cuenta_id, fecha: r.fecha, importe: r2(r.importe), nota: r.nota ?? undefined, createdBy: r.created_by ?? undefined, createdAt: r.created_at });

/** Días que separan dos fechas AAAA-MM-DD (b − a), sin líos de horario. */
export const diasEntre = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

/** Más reciente primero: por fecha y, a igual fecha, por cuándo se apuntó. */
export const ordenarSaldos = (xs: SaldoCaja[]) => [...xs].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.createdAt.localeCompare(a.createdAt));

export const DIAS_AVISO = 7;

/** Último saldo de cada cuenta activa, total y avisos de cuentas sin actualizar. */
export function estadoCaja(cuentas: CuentaCaja[], saldos: SaldoCaja[], hoy: string) {
  const ord = ordenarSaldos(saldos);
  const filas = cuentas.filter((c) => c.activa).sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)).map((c) => {
    const ultimo = ord.find((s) => s.cuentaId === c.id);
    const dias = ultimo ? diasEntre(ultimo.fecha, hoy) : null;
    return { cuenta: c, ultimo, dias, desactualizada: dias === null || dias > DIAS_AVISO };
  });
  const conSaldo = filas.filter((f) => f.ultimo);
  return {
    filas,
    total: r2(conSaldo.reduce((a, f) => a + f.ultimo!.importe, 0)),
    banco: r2(conSaldo.filter((f) => f.cuenta.tipo === 'banco').reduce((a, f) => a + f.ultimo!.importe, 0)),
    efectivo: r2(conSaldo.filter((f) => f.cuenta.tipo === 'efectivo').reduce((a, f) => a + f.ultimo!.importe, 0)),
    ultimoApunte: conSaldo.map((f) => f.ultimo!.fecha).sort().pop(),
    avisos: filas.filter((f) => f.desactualizada).map((f) => f.cuenta.nombre),
  };
}

export interface EntradaSaldo { cuentaId: string; fecha: string; importe: number | undefined; nota: string }
export function validarSaldo(e: EntradaSaldo, cuentas: CuentaCaja[], hoy: string): string | null {
  if (!cuentas.some((c) => c.id === e.cuentaId)) return 'Elige la cuenta.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha)) return 'Pon la fecha del saldo.';
  if (e.fecha > hoy) return 'La fecha no puede ser futura.';
  if (e.importe === undefined || !Number.isFinite(e.importe)) return 'Escribe el importe.';
  return null;
}
export const toDbSaldo = (e: EntradaSaldo) => ({ cuenta_id: e.cuentaId, fecha: e.fecha, importe: r2(e.importe), nota: e.nota.trim() || null });
