// Finanzas personales: dónde está el dinero, en qué se va y qué conviene mirar.
// Cada usuario ve solo lo suyo (lo garantiza la base de datos).
export const TIPOS_CUENTA = {
  banco: 'Banco', papel: 'Papel', ahorro: 'Ahorro', inversion: 'Inversión', bien: 'Casa, coche u otro bien', deuda: 'Deuda o préstamo', tarjeta: 'Tarjeta que se cobra una vez al mes',
} as const;
export type TipoCuenta = keyof typeof TIPOS_CUENTA;
export const COLOR_TIPO: Record<TipoCuenta, string> = { banco: '#2f6fd0', papel: '#1f9d55', ahorro: '#d99a00', inversion: '#7a4fd0', bien: '#0f8b8d', deuda: '#e0483d', tarjeta: '#46474d' };
/** Lo que se debe: suma al gastar y baja al pagar. */
export const esDeuda = (t: TipoCuenta) => t === 'deuda' || t === 'tarjeta';
export const CATEGORIAS_GASTO = ['Casa', 'Comida', 'Restaurantes', 'Transporte', 'Coche', 'Salud', 'Ropa', 'Ocio', 'Viajes', 'Suscripciones', 'Familia', 'Impuestos', 'Otros'];
export const CATEGORIAS_EMPRESA = ['Equipo', 'Programas', 'Publicidad', 'Gestoría', 'Dietas', 'Transporte', 'Coche', 'Viajes', 'Suscripciones', 'Restaurantes', 'Impuestos', 'Otros'];
export const CATEGORIAS_INGRESO = ['La Montada', 'DJ', 'Real Madrid', 'Nómina', 'Otros'];

export type Ambito = 'personal' | 'empresa';
export interface CuentaPersonal { id: string; nombre: string; tipo: TipoCuenta; /** En una deuda, lo que se debe (positivo). */ saldo: number; saldoFecha: string; saldoEn: string; ambito?: Ambito; /** Inversión: lo que has metido. */ aportado?: number; /** Euros al día que da hoy. */ rendimientoDia?: number; participaciones?: number; /** Tarjeta: días del mes entre los que suelen cobrarla y de qué cuenta. */ cargoDesde?: number; cargoHasta?: number; cargoCuentaId?: string }
export type TipoMovP = 'gasto' | 'ingreso' | 'traspaso';
export interface MovPersonal { id: string; cuentaId: string; destinoId?: string; fecha: string; tipo: TipoMovP; importe: number; categoria: string; concepto: string; fijo: boolean; /** Marcado como «me lo podía haber ahorrado». */ evitable?: boolean; /** Pago de un gasto mensual. */ gastoFijoId?: string; creadoEn: string }

type Raw = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined || v === '' ? undefined : Number(v));
export const mapCuentaP = (r: Raw): CuentaPersonal => ({ id: String(r.id), nombre: String(r.nombre), tipo: r.tipo as TipoCuenta, saldo: Number(r.saldo) || 0, saldoFecha: String(r.saldo_fecha), saldoEn: String(r.saldo_en), ambito: r.ambito === 'empresa' ? 'empresa' : 'personal', aportado: num(r.aportado), rendimientoDia: num(r.rendimiento_dia), participaciones: num(r.participaciones), cargoDesde: num(r.cargo_desde), cargoHasta: num(r.cargo_hasta), cargoCuentaId: r.cargo_cuenta_id ? String(r.cargo_cuenta_id) : undefined });
export const mapMovP = (r: Raw): MovPersonal => ({ id: String(r.id), cuentaId: String(r.cuenta_id), destinoId: r.destino_id ? String(r.destino_id) : undefined, fecha: String(r.fecha), tipo: r.tipo as TipoMovP, importe: Number(r.importe) || 0, categoria: String(r.categoria ?? ''), concepto: String(r.concepto ?? ''), fijo: !!r.fijo, evitable: !!r.evitable, gastoFijoId: r.gasto_fijo_id ? String(r.gasto_fijo_id) : undefined, creadoEn: String(r.created_at) });

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const suma = <T,>(xs: T[], f: (x: T) => number) => r2(xs.reduce((a, x) => a + f(x), 0));

/**
 * Saldo de hoy: el último saldo escrito más lo apuntado después. Lo del mismo día cuenta si se
 * apuntó después de escribir el saldo. Lo que tiene fecha futura no cuenta hasta que llega.
 */
export function saldoDe(c: CuentaPersonal, movs: MovPersonal[], hoy: string): number {
  const signo = esDeuda(c.tipo) ? -1 : 1;
  let s = c.saldo;
  for (const m of movs) {
    if (m.fecha > hoy || m.fecha < c.saldoFecha || (m.fecha === c.saldoFecha && Date.parse(m.creadoEn) <= Date.parse(c.saldoEn))) continue;
    if (m.cuentaId === c.id) s += signo * (m.tipo === 'ingreso' ? m.importe : -m.importe);
    if (m.destinoId === c.id) s += signo * m.importe;
  }
  return r2(s);
}

/** Lo ganado o perdido de una inversión, en euros y en % sobre lo aportado. */
export function ganancia(c: CuentaPersonal, saldo: number): { euros: number; pct: number } | null {
  if (c.tipo !== 'inversion' || !c.aportado) return null;
  const euros = r2(saldo - c.aportado);
  return { euros, pct: r2((euros / c.aportado) * 100) };
}

export function patrimonio(cuentas: CuentaPersonal[], movs: MovPersonal[], hoy: string) {
  const filas = cuentas.map((c) => ({ cuenta: c, saldo: saldoDe(c, movs, hoy) })).sort((a, b) => Object.keys(TIPOS_CUENTA).indexOf(a.cuenta.tipo) - Object.keys(TIPOS_CUENTA).indexOf(b.cuenta.tipo) || b.saldo - a.saldo);
  const de = (...t: TipoCuenta[]) => suma(filas.filter((f) => t.includes(f.cuenta.tipo)), (f) => f.saldo);
  const tengo = de('banco', 'papel', 'ahorro', 'inversion', 'bien'), debo = de('deuda', 'tarjeta');
  return { filas, tengo, debo, neto: r2(tengo - debo), disponible: de('banco', 'papel', 'ahorro') };
}

/** Ingresos y gastos de un mes (AAAA-MM). Los traspasos entre cuentas propias no son ni una cosa ni la otra. */
export function resumenMes(movs: MovPersonal[], mes: string) {
  const xs = movs.filter((m) => m.fecha.startsWith(mes)), gastos = xs.filter((m) => m.tipo === 'gasto');
  const cat = new Map<string, number>();
  gastos.forEach((g) => cat.set(g.categoria, r2((cat.get(g.categoria) ?? 0) + g.importe)));
  const ingresado = suma(xs.filter((m) => m.tipo === 'ingreso'), (m) => m.importe), gastado = suma(gastos, (m) => m.importe);
  return { ingresado, gastado, ahorro: r2(ingresado - gastado), fijos: suma(gastos.filter((g) => g.fijo), (g) => g.importe), categorias: [...cat].map(([nombre, importe]) => ({ nombre, importe })).sort((a, b) => b.importe - a.importe) };
}

export const mesAnterior = (mes: string, n = 1) => { const [y, m] = mes.split('-').map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7); };

export interface Consejo { tono: 'bien' | 'ojo' | 'info'; titulo: string; texto: string }
const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' } as Intl.NumberFormatOptions);
/** Meses de gastos que conviene tener a mano antes de nada. */
export const MESES_COLCHON = 3;

/**
 * Consejos de orden y ahorro, sacados solo de lo apuntado. No recomienda inversiones.
 * Compara con los tres meses completos anteriores que tengan gastos apuntados.
 */
export function consejos(cuentas: CuentaPersonal[], movs: MovPersonal[], hoy: string): Consejo[] {
  if (!cuentas.length) return [{ tono: 'info', titulo: 'Empieza por tus cuentas', texto: 'Apunta dónde tienes el dinero: bancos, papel, ahorro, inversiones y lo que debas.' }];
  const out: Consejo[] = [], mes = hoy.slice(0, 7), p = patrimonio(cuentas, movs, hoy);
  const previos = [1, 2, 3].map((n) => resumenMes(movs, mesAnterior(mes, n))).filter((r) => r.gastado > 0);
  const negativas = p.filas.filter((f) => !esDeuda(f.cuenta.tipo) && f.saldo < 0);
  if (negativas.length) out.push({ tono: 'ojo', titulo: 'Hay cuentas en negativo', texto: `${negativas.map((f) => f.cuenta.nombre).join(', ')}: falta apuntar un ingreso o corregir el saldo.` });
  if (!previos.length) {
    out.push({ tono: 'info', titulo: 'Faltan datos para compararte', texto: 'Apunta tus gastos un mes completo y te diré cuánto colchón tienes y en qué gastas de más.' });
    return out;
  }
  const n = previos.length, media = suma(previos, (r) => r.gastado) / n, ingreso = suma(previos, (r) => r.ingresado) / n, meses = p.disponible / media;
  const cuanto = meses.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  out.push(meses < MESES_COLCHON
    ? { tono: 'ojo', titulo: 'Completa tu colchón', texto: `Tienes para ${cuanto} meses de gastos. Para llegar a ${MESES_COLCHON} te faltan ${eur(media * MESES_COLCHON - p.disponible)}.` }
    : { tono: 'bien', titulo: 'Colchón cubierto', texto: `Tienes para ${cuanto} meses de gastos (${eur(media)} al mes de media).` });
  if (ingreso > 0) {
    const pct = Math.round(((ingreso - media) / ingreso) * 100);
    out.push(pct < 0 ? { tono: 'ojo', titulo: 'Gastas más de lo que entra', texto: `De media salen ${eur(media)} al mes y entran ${eur(ingreso)}.` }
      : { tono: pct >= 20 ? 'bien' : 'ojo', titulo: `Ahorras el ${pct} %`, texto: pct >= 20 ? `De media te quedan ${eur(ingreso - media)} al mes.` : `Para llegar al 20 % tendrías que gastar ${eur(media - ingreso * 0.8)} menos al mes.` });
  }
  const subida = resumenMes(movs, mes).categorias.map((c) => ({ ...c, antes: suma(previos, (r) => r.categorias.find((x) => x.nombre === c.nombre)?.importe ?? 0) / n }))
    .filter((c) => c.antes > 0 && c.importe > c.antes * 1.25 && c.importe - c.antes >= 30).sort((a, b) => b.importe - b.antes - (a.importe - a.antes))[0];
  if (subida) out.push({ tono: 'ojo', titulo: `Este mes gastas más en ${subida.nombre}`, texto: `Llevas ${eur(subida.importe)} y lo normal son ${eur(subida.antes)}.` });
  const fijos = suma(previos, (r) => r.fijos) / n;
  if (fijos > 0) out.push({ tono: ingreso > 0 && fijos > ingreso / 2 ? 'ojo' : 'info', titulo: 'Gastos fijos', texto: `Son ${eur(fijos)} al mes, ${eur(fijos * 12)} al año. Repasa los que ya no uses.` });
  const deuda = suma(p.filas.filter((f) => f.cuenta.tipo === 'deuda'), (f) => f.saldo);
  if (deuda > 0) out.push({ tono: 'info', titulo: 'Deudas', texto: `Debes ${eur(deuda)}.${meses >= MESES_COLCHON ? ' Con el colchón cubierto, mira si te sale a cuenta adelantar la que tenga más interés.' : ' Primero completa el colchón y sigue pagando las cuotas.'}` });
  return out;
}

/** Los consejos miran solo lo personal: el dinero de la empresa no es colchón tuyo. */
export function consejosPersonales(cuentas: CuentaPersonal[], movs: MovPersonal[], hoy: string): Consejo[] {
  const mias = cuentas.filter((c) => c.ambito !== 'empresa'), ids = new Set(mias.map((c) => c.id));
  const out = consejos(mias, movs.filter((m) => ids.has(m.cuentaId) || (!!m.destinoId && ids.has(m.destinoId))), hoy);
  const empresa = patrimonio(cuentas.filter((c) => c.ambito === 'empresa'), movs, hoy).disponible;
  if (empresa > 0) out.push({ tono: 'info', titulo: 'El dinero de la empresa va aparte', texto: `Hay ${eur(empresa)} en la empresa. De ahí salen antes el IVA, los impuestos y los pagos pendientes.` });
  const filas = patrimonio(mias, movs, hoy).filas, papel = suma(filas.filter((f) => f.cuenta.tipo === 'papel'), (f) => f.saldo);
  if (papel >= 3000) out.push({ tono: 'info', titulo: 'Papel en casa', texto: `Tienes ${eur(papel)} en casa: no rinde y se puede perder o robar. Mira si tu seguro de hogar lo cubre y hasta cuánto.` });
  return out;
}
