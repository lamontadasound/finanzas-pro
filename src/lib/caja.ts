// Caja de La Montada: cuentas (banco o efectivo) y los saldos que se van
// apuntando en cada una. Lo que vale es el último saldo de cada cuenta.
// Todo vive en la base de datos (tablas cuentas_caja y saldos_caja).
// Desde que se activa la caja calculada (ajustes_linea.caja_calculada_desde), el saldo de
// cada cuenta = último saldo real apuntado + cobros − pagos posteriores (ver cajaCalculada).
import type { Movimiento } from './movimientos';
import type { SublineaId } from './sublineas';
export interface CuentaCaja { id: string; nombre: string; tipo: 'banco' | 'efectivo'; iban?: string; activa: boolean; orden: number; /** Métodos de pago que van a esta cuenta si el movimiento no dice cuenta. */ metodos: string[]; /** Apartado al que pertenece el dinero. */ sublinea?: SublineaId }
/** Sin apartado indicado, el dinero es de Audiovisual. */
export const sublineaDeCuenta = (c: Pick<CuentaCaja, 'sublinea'>): SublineaId => c.sublinea ?? 'principal';
export interface SaldoCaja { id: string; cuentaId: string; fecha: string; importe: number; nota?: string; createdBy?: string; createdAt: string }

export type RawCuenta = { id: string; nombre: string; tipo: string; iban: string | null; activa: boolean; orden: number; metodos?: string[] | null; sublinea?: string | null };
export type RawSaldo = { id: string; cuenta_id: string; fecha: string; importe: number | string; nota: string | null; created_by: string | null; created_at: string };

const r2 = (x: number | string | null | undefined) => Math.round((Number(x) || 0) * 100) / 100 || 0;
export const mapCuenta = (r: RawCuenta): CuentaCaja => ({ id: r.id, nombre: r.nombre, tipo: r.tipo === 'efectivo' ? 'efectivo' : 'banco', iban: r.iban ?? undefined, activa: r.activa, orden: r.orden, metodos: Array.isArray(r.metodos) ? r.metodos : [], sublinea: (r.sublinea ?? undefined) as SublineaId | undefined });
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

// ── Caja calculada ───────────────────────────────────────────────────────────
export const CLAVE_CAJA_DESDE = 'caja_calculada_desde';
export const DIFERENCIA_AVISO = 50;
export const leerFecha = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Cuenta de un movimiento: la suya si la tiene; si no, la de su apartado que tenga asignado su método de pago. */
export const cuentaDeMovimiento = (m: Pick<Movimiento, 'cuentaId' | 'metodo' | 'sublinea'>, cuentas: CuentaCaja[]): string | undefined =>
  (m.cuentaId && cuentas.some((c) => c.id === m.cuentaId) ? m.cuentaId : m.metodo ? cuentas.find((c) => c.activa && c.metodos.includes(m.metodo!) && sublineaDeCuenta(c) === (m.sublinea ?? 'principal'))?.id : undefined);

const efecto = (m: Movimiento) => (m.tipo === 'Entrada' ? m.total : -m.total);
const suma = (ms: Movimiento[]) => r2(ms.reduce((a, m) => a + efecto(m), 0));

export interface FilaCaja {
  cuenta: CuentaCaja; ultimo?: SaldoCaja; dias: number | null; desactualizada: boolean;
  /** Saldo de hoy: último saldo real + movimientos posteriores. null = falta el saldo inicial. */
  calculado: number | null;
  /** Movimientos de la cuenta desde el último saldo real (los que explican el saldo calculado). */
  movimientos: Movimiento[];
  /** Saldo real − calculado en el último apunte (null si es el primero). */
  descuadre: number | null; descuadrada: boolean;
  /** Todos los movimientos de la cuenta desde el arranque, para comprobar un apunte nuevo. */
  propios: Movimiento[];
}

/**
 * Caja de La Montada. Sin fecha de arranque, es la de siempre (último saldo apuntado).
 * Con fecha de arranque: cada cuenta parte de su último saldo real (de esa fecha o posterior)
 * y suma los cobros y resta los pagos con fecha posterior a ese saldo y no futura.
 * El saldo real de un día incluye todo lo de ese día. Lo anterior al arranque no cuenta.
 */
export function cajaCalculada(cuentas: CuentaCaja[], saldos: SaldoCaja[], movs: Movimiento[], hoy: string, desde: string | null) {
  if (!desde) {
    const e = estadoCaja(cuentas, saldos, hoy);
    return { ...e, activa: false as const, desde: null, sinCuenta: [] as Movimiento[], descuadres: [] as string[],
      filas: e.filas.map((f): FilaCaja => ({ ...f, calculado: f.ultimo?.importe ?? null, movimientos: [], descuadre: null, descuadrada: false, propios: [] })) };
  }
  const ord = ordenarSaldos(saldos.filter((s) => s.fecha >= desde));
  const vivos = movs.filter((m) => m.fecha > desde && m.fecha <= hoy).map((m) => ({ m, cuentaId: cuentaDeMovimiento(m, cuentas) }));
  const filas = cuentas.filter((c) => c.activa).sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)).map((c): FilaCaja => {
    const aps = ord.filter((s) => s.cuentaId === c.id), ultimo = aps[0], previo = aps[1];
    const propios = vivos.filter((x) => x.cuentaId === c.id).map((x) => x.m);
    const movimientos = ultimo ? propios.filter((m) => m.fecha > ultimo.fecha) : [];
    const descuadre = ultimo && previo ? r2(ultimo.importe - (previo.importe + suma(propios.filter((m) => m.fecha > previo.fecha && m.fecha <= ultimo.fecha)))) : null;
    const dias = ultimo ? diasEntre(ultimo.fecha, hoy) : null;
    return { cuenta: c, ultimo, dias, desactualizada: dias === null || dias > DIAS_AVISO, calculado: ultimo ? r2(ultimo.importe + suma(movimientos)) : null,
      movimientos, descuadre, descuadrada: descuadre !== null && Math.abs(descuadre) > DIFERENCIA_AVISO, propios };
  });
  const con = filas.filter((f) => f.calculado !== null), tot = (fs: FilaCaja[]) => r2(fs.reduce((a, f) => a + f.calculado!, 0));
  return {
    activa: true as const, desde, filas, total: tot(con), banco: tot(con.filter((f) => f.cuenta.tipo === 'banco')), efectivo: tot(con.filter((f) => f.cuenta.tipo === 'efectivo')),
    ultimoApunte: con.map((f) => f.ultimo!.fecha).sort().pop(),
    avisos: filas.filter((f) => f.desactualizada).map((f) => f.cuenta.nombre),
    descuadres: filas.filter((f) => f.descuadrada).map((f) => f.cuenta.nombre),
    sinCuenta: vivos.filter((x) => !x.cuentaId).map((x) => x.m).sort((a, b) => b.fecha.localeCompare(a.fecha)),
  };
}
export type EstadoCaja = ReturnType<typeof cajaCalculada>;

/** La caja de un solo apartado (o la de toda la empresa con «todas»). */
export function cajaDeSublinea(est: EstadoCaja, sub: SublineaId | 'todas') {
  const filas = sub === 'todas' ? est.filas : est.filas.filter((f) => sublineaDeCuenta(f.cuenta) === sub);
  const nombres = new Set(filas.map((f) => f.cuenta.nombre));
  return {
    filas, total: r2(filas.reduce((a, f) => a + (f.calculado ?? 0), 0)), ultimoApunte: filas.flatMap((f) => (f.ultimo ? [f.ultimo.fecha] : [])).sort().pop(),
    descuadres: est.descuadres.filter((n) => nombres.has(n)), sinCuenta: sub === 'todas' ? est.sinCuenta : est.sinCuenta.filter((m) => (m.sublinea ?? 'principal') === sub),
  };
}

/** Al apuntar un saldo real: lo que dice la app ese día y los movimientos desde el último apunte. */
export function comprobarApunte(f: FilaCaja, fecha: string) {
  if (!f.ultimo || fecha < f.ultimo.fecha) return { calculado: null, movimientos: [] as Movimiento[] };
  const movimientos = f.propios.filter((m) => m.fecha > f.ultimo!.fecha && m.fecha <= fecha);
  return { calculado: r2(f.ultimo.importe + suma(movimientos)), movimientos };
}
