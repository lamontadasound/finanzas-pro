// Reparto del trimestre de La Montada: beneficio por sublínea, lo que toca a
// cada socio según los porcentajes de su sublínea, lo ya retirado, lo
// pendiente y el máximo que se puede repartir sin bajar del colchón de caja.
import type { Gasto, GastoEvento, Ingreso, MovimientoSocio, Socio } from '../types';
import { resultadosPorSublinea, SUBLINEAS, type SublineaId, type ResultadoSublinea } from './sublineas';

export interface PorcentajeSublinea { sublinea: SublineaId; socioId: string; porcentaje: number; desde: string }
export type RawPorcentaje = { sublinea: string; socio_id: string; porcentaje: number | string; desde: string };
export const mapPorcentaje = (r: RawPorcentaje): PorcentajeSublinea => ({ sublinea: r.sublinea as SublineaId, socioId: r.socio_id, porcentaje: Number(r.porcentaje) || 0, desde: r.desde });

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;

export const trimestre = (year: number, q: 1 | 2 | 3 | 4) => {
  const m0 = (q - 1) * 3 + 1, m1 = m0 + 2;
  const fin = new Date(Date.UTC(year, m1, 0)).getUTCDate();
  return { inicio: `${year}-${String(m0).padStart(2, '0')}-01`, fin: `${year}-${String(m1).padStart(2, '0')}-${fin}`, etiqueta: `T${q} ${year}` };
};
export const trimestreDe = (iso: string) => ({ year: +iso.slice(0, 4), q: (Math.floor((+iso.slice(5, 7) - 1) / 3) + 1) as 1 | 2 | 3 | 4 });

/** Porcentajes vigentes en una fecha: para cada sublínea, la última tabla con «desde» ≤ fecha. */
export function porcentajesVigentes(ps: PorcentajeSublinea[], fecha: string): Record<SublineaId, Map<string, number>> {
  const out = Object.fromEntries(SUBLINEAS.map((s) => [s.id, new Map<string, number>()])) as Record<SublineaId, Map<string, number>>;
  for (const s of SUBLINEAS) {
    const fechas = ps.filter((p) => p.sublinea === s.id && p.desde <= fecha).map((p) => p.desde).sort();
    const ult = fechas.pop();
    if (ult) for (const p of ps) if (p.sublinea === s.id && p.desde === ult) out[s.id].set(p.socioId, p.porcentaje);
  }
  return out;
}

export const conceptoReparto = (etiqueta: string) => `Reparto ${etiqueta}`;

/** Parte de un reparto asignada a un trimestre y, opcionalmente, a una sublínea (null = sin sublínea). */
export interface AsignacionReparto { movimientoId: string; anio: number; trimestre: 1 | 2 | 3 | 4; sublinea: SublineaId | null; importe: number }
export type RawAsignacion = { movimiento_id: string; anio: number; trimestre: number; sublinea: string | null; importe: number | string };
export const mapAsignacion = (r: RawAsignacion): AsignacionReparto => ({ movimientoId: r.movimiento_id, anio: Number(r.anio), trimestre: Math.min(4, Math.max(1, Number(r.trimestre))) as 1 | 2 | 3 | 4, sublinea: (SUBLINEAS.some((s) => s.id === r.sublinea) ? r.sublinea : null) as SublineaId | null, importe: Number(r.importe) || 0 });
export const toDbAsignacion = (a: AsignacionReparto) => ({ movimiento_id: a.movimientoId, anio: a.anio, trimestre: a.trimestre, sublinea: a.sublinea, importe: r2(a.importe) });

const ETIQUETA = /^Reparto T([1-4]) (\d{4})$/;
/** Asignaciones de un reparto. Si no tiene ninguna guardada: todo a su trimestre (por la fecha o por el concepto «Reparto T3 2026») y sin sublínea. */
export function asignacionesDe(m: MovimientoSocio, todas: AsignacionReparto[]): AsignacionReparto[] {
  if (m.tipo !== 'reparto_beneficio_cobrado' || !(m.cantidad > 0)) return [];
  const propias = todas.filter((a) => a.movimientoId === m.id);
  if (propias.length) return propias;
  const e = m.concepto?.trim().match(ETIQUETA);
  const t = e ? { year: +e[2], q: +e[1] as 1 | 2 | 3 | 4 } : trimestreDe(m.fecha);
  return [{ movimientoId: m.id, anio: t.year, trimestre: t.q, sublinea: null, importe: r2(m.cantidad) }];
}

export type ClaveRetirado = SublineaId | 'sin';
const ceroSub = () => Object.fromEntries(SUBLINEAS.map((s) => [s.id, 0])) as Record<SublineaId, number>;
const ceroRet = () => ({ ...ceroSub(), sin: 0 }) as Record<ClaveRetirado, number>;

export interface FilaSocio {
  socio: Socio; porSublinea: Record<SublineaId, number>; corresponde: number;
  retirado: number; retiradoPorSublinea: Record<ClaveRetirado, number>;
  /** Lo que quedó de los trimestres anteriores del año (negativo = retiró de más). */
  arrastre: number;
  /** Le toca − retirado + arrastre. Negativo = ha retirado de más en el año. */
  acumulado: number;
  /** Lo que se le puede pagar ahora: el acumulado, nunca negativo. */
  pendiente: number;
}

/**
 * Acuerdo de La Montada (15/12/2026): en 2026 no hay reparto, todo el beneficio paga la inversión.
 * Desde 2027 el beneficio va primero a la deuda que quede y solo lo que sobra se reparte.
 */
export const ANIO_SIN_REPARTO = 2026;
export const CLAVE_DEUDA = 'deuda_empresa';
/** Importe guardado en ajustes; null = todavía no se ha indicado cuánta deuda queda. */
export const leerDeuda = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));

interface OpcionesReparto {
  /** Deuda que queda al cerrar 2026. undefined = la línea no usa esta regla; null = sin indicar (no se reparte nada). */
  deuda?: number | null;
  year: number; q: 1 | 2 | 3 | 4;
  ingresos: Ingreso[]; generales: Gasto[]; gastosEvento: GastoEvento[];
  socios: Socio[]; movimientos: MovimientoSocio[]; porcentajes: PorcentajeSublinea[];
  saldoCaja: number | null; colchon: number;
  asignaciones?: AsignacionReparto[];
}

/** Beneficio y reparto de un solo trimestre, sin tener en cuenta los anteriores. */
/** Mientras Casino e Instalaciones no repartan por separado, todo va con los porcentajes de Audiovisual. */
export const REPARTO_SOLO_AUDIOVISUAL = true;

function beneficioTrimestre(o: OpcionesReparto, year: number, q: 1 | 2 | 3 | 4) {
  const t = trimestre(year, q);
  const en = (d?: string) => !!d && d.slice(0, 10) >= t.inicio && d.slice(0, 10) <= t.fin;
  const ing = o.ingresos.filter((i) => en(i.fechaEvento) && i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto');
  const ids = new Set(ing.map((i) => i.id));
  // Criterio único: los gastos de evento cuentan en la fecha de su evento; los generales, en la suya.
  const reales: ResultadoSublinea[] = resultadosPorSublinea(ing, o.generales.filter((g) => en(g.fecha)), o.gastosEvento.filter((g) => ids.has(g.ingresoId)));
  // Por ahora todo el beneficio (también Casino e Instalaciones) se reparte con los % de Audiovisual.
  const sublineas: ResultadoSublinea[] = REPARTO_SOLO_AUDIOVISUAL
    ? reales.map((x) => x.id === 'principal' ? { ...x, beneficio: r2(reales.reduce((n, y) => n + y.beneficio, 0)) } : { ...x, beneficio: 0 })
    : reales;
  return { t, sublineas, beneficio: r2(sublineas.reduce((a, x) => a + x.beneficio, 0)) };
}

/** Qué parte del beneficio del trimestre se puede repartir y cuánta deuda queda después. */
function trasDeuda(o: OpcionesReparto, q: 1 | 2 | 3 | 4, beneficio: number): { repartible: number; deudaRestante: number | null } {
  if (o.deuda === undefined || o.year < ANIO_SIN_REPARTO) return { repartible: beneficio, deudaRestante: null };
  if (o.year === ANIO_SIN_REPARTO || o.deuda === null) return { repartible: 0, deudaRestante: o.deuda };
  let antes = 0;
  for (let y = ANIO_SIN_REPARTO + 1; y <= o.year; y++) for (const n of [1, 2, 3, 4] as const) if (y < o.year || n < q) antes += beneficioTrimestre(o, y, n).beneficio;
  const despues = antes + beneficio, sobra = (b: number) => Math.max(0, b - o.deuda!);
  return { repartible: r2(sobra(despues) - sobra(antes)), deudaRestante: r2(Math.max(0, o.deuda - despues)) };
}

function baseTrimestre(o: OpcionesReparto, q: 1 | 2 | 3 | 4) {
  const { t, sublineas, beneficio } = beneficioTrimestre(o, o.year, q);
  const { repartible, deudaRestante } = trasDeuda(o, q, beneficio);
  const parte = repartible === beneficio ? 1 : beneficio ? repartible / beneficio : 0;
  const pct = porcentajesVigentes(o.porcentajes, t.fin);
  const asign = o.movimientos.filter((m) => m.tipo === 'reparto_beneficio_cobrado').flatMap((m) => asignacionesDe(m, o.asignaciones ?? []).map((a) => ({ ...a, socioId: m.socioId })))
    .filter((a) => a.anio === o.year && a.trimestre === q);
  const filas = o.socios.filter((s) => s.activo !== false).map((s) => {
    const porSublinea = Object.fromEntries(SUBLINEAS.map((sl) => [sl.id, sublineas.find((x) => x.id === sl.id)!.beneficio * parte * (pct[sl.id].get(s.id) ?? 0) / 100])) as Record<SublineaId, number>;
    const retiradoPorSublinea = ceroRet();
    for (const a of asign) if (a.socioId === s.id) retiradoPorSublinea[a.sublinea ?? 'sin'] = r2(retiradoPorSublinea[a.sublinea ?? 'sin'] + a.importe);
    const bruto = Object.values(porSublinea).reduce((a, b) => a + b, 0);
    return { socio: s, porSublinea, bruto, corresponde: r2(bruto), retiradoPorSublinea, retirado: r2(Object.values(retiradoPorSublinea).reduce((a, b) => a + b, 0)), tienePct: SUBLINEAS.some((sl) => pct[sl.id].has(s.id)) };
  });
  return { ...t, q, sublineas, pct, filas, beneficio, repartible, aDeuda: r2(beneficio - repartible), deudaRestante };
}

/** En 2026 lo retirado se conserva, pero no queda nada pendiente ni «de más». */
export const sinReparto = (o: { year: number; deuda?: number | null }) => o.deuda !== undefined && o.year === ANIO_SIN_REPARTO;

export function calcularReparto(opts: OpcionesReparto) {
  const cerrado = sinReparto(opts);
  // Se recorren los trimestres del año hasta el pedido para arrastrar lo que quedó pendiente o se retiró de más.
  const previos = ([1, 2, 3, 4] as const).filter((n) => n < opts.q).map((n) => baseTrimestre(opts, n));
  const b = baseTrimestre(opts, opts.q);
  const arrastreBruto = (id: string) => previos.reduce((acc, p) => { const f = p.filas.find((x) => x.socio.id === id); return acc + (f ? f.bruto - f.retirado : 0); }, 0);
  const filas: FilaSocio[] = b.filas.map(({ tienePct: _t, bruto, ...f }) => {
    const ab = cerrado ? 0 : arrastreBruto(f.socio.id), arrastre = r2(ab), acumulado = cerrado ? 0 : r2(bruto - f.retirado + ab);
    return { ...f, arrastre, acumulado, pendiente: Math.max(0, acumulado) };
  }).filter((f) => f.corresponde !== 0 || f.retirado !== 0 || f.arrastre !== 0 || b.filas.find((x) => x.socio.id === f.socio.id)?.tienePct);
  const pendienteTotal = r2(filas.reduce((a, f) => a + f.pendiente, 0));
  const maximo = opts.saldoCaja === null ? 0 : r2(Math.max(0, opts.saldoCaja - opts.colchon));
  const sumaPct = Object.fromEntries(SUBLINEAS.map((s) => [s.id, r2([...b.pct[s.id].values()].reduce((a, x) => a + x, 0))])) as Record<SublineaId, number>;
  return { inicio: b.inicio, fin: b.fin, etiqueta: b.etiqueta, q: b.q, sublineas: b.sublineas, beneficio: b.beneficio, repartible: b.repartible, aDeuda: b.aDeuda, deudaRestante: b.deudaRestante, sinReparto: cerrado, filas, pendienteTotal, maximo, cabe: pendienteTotal <= maximo, sumaPct, conceptoReparto: conceptoReparto(b.etiqueta) };
}

export interface FilaAnual {
  socio: Socio;
  toca: Record<SublineaId, number>; tocaTotal: number;
  retirado: Record<ClaveRetirado, number>; retiradoTotal: number;
  /** Le toca − retirado en el año, con signo (negativo = retirado de más). */
  pendiente: number;
  porTrimestre: { q: 1 | 2 | 3 | 4; toca: number; retirado: number; acumulado: number }[];
  /** Sin redondear, para que los totales cuadren al céntimo. */
  bruto: number; tocaBruto: Record<SublineaId, number>;
}
/** Reparto del año: suma de los cuatro trimestres con el mismo criterio que la vista trimestral. */
export function calcularAnio(opts: Omit<OpcionesReparto, 'q'>) {
  const cerrado = sinReparto(opts);
  const qs = ([1, 2, 3, 4] as const).map((q) => baseTrimestre({ ...opts, q }, q));
  const socios = opts.socios.filter((s) => s.activo !== false);
  const filas: FilaAnual[] = socios.map((s) => {
    const toca = ceroSub(), retirado = ceroRet();
    let acc = 0;
    const porTrimestre = qs.map((t) => {
      const f = t.filas.find((x) => x.socio.id === s.id)!;
      for (const sl of SUBLINEAS) toca[sl.id] += f.porSublinea[sl.id]; // sin redondear: se redondea al final
      for (const k of Object.keys(retirado) as ClaveRetirado[]) retirado[k] = r2(retirado[k] + f.retiradoPorSublinea[k]);
      if (!cerrado) acc += f.bruto - f.retirado;
      return { q: t.q, toca: f.corresponde, retirado: f.retirado, acumulado: r2(acc) };
    });
    const bruto = Object.values(toca).reduce((a, b) => a + b, 0), retiradoTotal = r2(Object.values(retirado).reduce((a, b) => a + b, 0));
    return { socio: s, tocaBruto: { ...toca }, bruto, toca: Object.fromEntries(SUBLINEAS.map((sl) => [sl.id, r2(toca[sl.id])])) as Record<SublineaId, number>, tocaTotal: r2(bruto), retirado, retiradoTotal, pendiente: cerrado ? 0 : r2(bruto - retiradoTotal), porTrimestre };
  }).filter((f) => f.tocaTotal !== 0 || f.retiradoTotal !== 0);
  const beneficio = r2(qs.reduce((a, t) => a + t.beneficio, 0));
  const porSublinea = SUBLINEAS.map((sl) => ({ ...sl, beneficio: r2(qs.reduce((a, t) => a + t.sublineas.find((x) => x.id === sl.id)!.beneficio, 0)) }));
  const tot = (f: (x: (typeof filas)[number]) => number) => r2(filas.reduce((a, x) => a + f(x), 0));
  // Totales con los importes sin redondear, para que cuadren al céntimo con el beneficio.
  const tocaTot = filas.reduce((a, x) => a + x.bruto, 0), retTot = tot((x) => x.retiradoTotal);
  return {
    year: opts.year, beneficio, aDeuda: r2(qs.reduce((a, t) => a + t.aDeuda, 0)), deudaRestante: qs[3].deudaRestante, sinReparto: cerrado, porSublinea, trimestres: qs.map((t) => ({ q: t.q, etiqueta: t.etiqueta, beneficio: t.beneficio })), filas,
    totales: { toca: Object.fromEntries(SUBLINEAS.map((sl) => [sl.id, r2(filas.reduce((a, x) => a + x.tocaBruto[sl.id], 0))])) as Record<SublineaId, number>, tocaTotal: r2(tocaTot),
      retirado: Object.fromEntries((['principal', 'casino', 'instalaciones', 'sin'] as ClaveRetirado[]).map((k) => [k, tot((x) => x.retirado[k])])) as Record<ClaveRetirado, number>, retiradoTotal: retTot, pendiente: cerrado ? 0 : r2(tocaTot - retTot) },
  };
}

/** Comprueba los importes que se van a registrar antes de crear los movimientos. */
export function validarRegistro(importes: Record<string, number>, maximo: number): string | null {
  const vals = Object.values(importes);
  if (vals.some((v) => !Number.isFinite(v) || v < 0)) return 'Los importes no pueden ser negativos.';
  const total = r2(vals.reduce((a, b) => a + b, 0));
  if (total <= 0) return 'No hay nada que repartir.';
  if (total > maximo) return `No hay caja suficiente: se pueden repartir como máximo ${maximo.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })} sin bajar del colchón.`;
  return null;
}
