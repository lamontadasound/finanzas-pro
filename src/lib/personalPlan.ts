// Une tus finanzas personales con lo que ganas: cuánto entra de verdad, cuándo y cuánto puedes gastar.
// Es una cuenta con tus porcentajes, no asesoramiento financiero.
import type { Gasto, GastoEvento, Ingreso, MovimientoSocio, Socio } from '../types';
import { resolveLinea } from '../config/resolveLinea';
import { cobrosDe, desglosePendiente } from './cobros';
import { gastoEventoSinIVA } from './ingresoRentabilidad';
import { mesAnterior } from './personal';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100 || 0;
const mias = ['dj', 'real_madrid'];
export interface MesGanado { mes: string; dj: number; realMadrid: number; montada: number; gastos: number; neto: number }
export interface PorCobrar { id: string; fecha: string; cliente: string; importe: number; retrasado: boolean }
export interface DatosNegocio { ingresos: Ingreso[]; gastos: Gasto[]; gastosEvento: GastoEvento[]; socios: Socio[]; movimientos: MovimientoSocio[] }

/** Lo que te ha entrado cada mes, por el día en que se cobró y sin IVA. De La Montada, solo lo que has cobrado tú. */
export function ganadoPorMes(d: DatosNegocio, meses: string[]): MesGanado[] {
  const filas = new Map(meses.map((mes) => [mes, { mes, dj: 0, realMadrid: 0, montada: 0, gastos: 0, neto: 0 }]));
  const yo = new Set(d.socios.filter((s) => /^julia(?: centeno)?$/i.test(s.nombre.trim())).map((s) => s.id));
  const de = (fecha?: string) => filas.get((fecha ?? '').slice(0, 7));
  for (const c of cobrosDe(d.ingresos)) {
    const l = resolveLinea(c.ingreso), f = de(c.fecha);
    if (f && l === 'dj') f.dj += c.base; else if (f && l === 'real_madrid') f.realMadrid += c.base;
  }
  for (const g of d.gastos) {
    const f = de(g.fechaPago || g.fecha); if (!f || g.estadoPago === 'pendiente') continue;
    if (mias.includes(resolveLinea(g))) f.gastos += g.baseImponible; else if (g.socioId && yo.has(g.socioId)) f.montada += g.baseImponible;
  }
  const porId = new Map(d.ingresos.map((i) => [i.id, i]));
  for (const g of d.gastosEvento) {
    const f = de(g.fecha); if (!f || g.estadoPago === 'pendiente') continue;
    if (mias.includes(resolveLinea(porId.get(g.ingresoId) ?? g))) f.gastos += gastoEventoSinIVA(g); else if (g.socioId && yo.has(g.socioId)) f.montada += gastoEventoSinIVA(g);
  }
  for (const m of d.movimientos) { const f = de(m.fecha); if (f && m.tipo === 'reparto_beneficio_cobrado' && !m.sinEfectoCaja && yo.has(m.socioId)) f.montada += m.cantidad; }
  return meses.map((x) => { const f = filas.get(x)!; return { mes: x, dj: r2(f.dj), realMadrid: r2(f.realMadrid), montada: r2(f.montada), gastos: r2(f.gastos), neto: r2(f.dj + f.realMadrid + f.montada - f.gastos) }; });
}

/** DJ y Real Madrid que faltan por cobrar, con la fecha prevista (o la del evento). */
export function porCobrar(ingresos: Ingreso[], hoy: string): PorCobrar[] {
  return ingresos.filter((i) => mias.includes(resolveLinea(i)) && i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto')
    .map((i) => { const fecha = (i.fechaCobroPrevista || i.fechaEvento || '').slice(0, 10); return { id: i.id, fecha, cliente: i.cliente || i.concepto, importe: r2(desglosePendiente(i).total), retrasado: !!fecha && fecha < hoy }; })
    .filter((x) => x.importe > 0.01).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Media de los últimos 12 meses completos, desde el primero con dinero: así los meses flojos también cuentan. */
export function mediaMensual(d: DatosNegocio, hoy: string) {
  const filas = ganadoPorMes(d, Array.from({ length: 12 }, (_, k) => mesAnterior(hoy.slice(0, 7), 12 - k)));
  const i = filas.findIndex((f) => f.dj || f.realMadrid || f.montada);
  const xs = i < 0 ? [] : filas.slice(i);
  return { meses: xs.length, media: xs.length ? r2(xs.reduce((a, f) => a + f.neto, 0) / xs.length) : 0 };
}

export interface Ajustes { impuestosPct: number; ahorroPct: number }
export const AJUSTES_INICIALES: Ajustes = { impuestosPct: 20, ahorroPct: 20 };
/** De lo que entra: primero impuestos, luego ahorro (sobre lo que queda) y el resto es para gastar. */
export function planMes(media: number, a: Ajustes, gastado: number, hoy: string) {
  const base = Math.max(0, media), impuestos = r2(base * a.impuestosPct / 100), ahorro = r2((base - impuestos) * a.ahorroPct / 100), gastar = r2(base - impuestos - ahorro);
  const [y, m, d] = hoy.split('-').map(Number), dias = new Date(Date.UTC(y, m, 0)).getUTCDate() - d + 1, queda = r2(gastar - gastado);
  return { impuestos, ahorro, gastar, queda, dias, alDia: r2(Math.max(0, queda) / dias) };
}
