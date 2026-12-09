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

export interface FilaSocio { socio: Socio; porSublinea: Record<SublineaId, number>; corresponde: number; retirado: number; pendiente: number }

export function calcularReparto(opts: {
  year: number; q: 1 | 2 | 3 | 4;
  ingresos: Ingreso[]; generales: Gasto[]; gastosEvento: GastoEvento[];
  socios: Socio[]; movimientos: MovimientoSocio[]; porcentajes: PorcentajeSublinea[];
  saldoCaja: number | null; colchon: number;
}) {
  const t = trimestre(opts.year, opts.q);
  const en = (d?: string) => !!d && d.slice(0, 10) >= t.inicio && d.slice(0, 10) <= t.fin;
  const ing = opts.ingresos.filter((i) => en(i.fechaEvento) && i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto');
  const ids = new Set(ing.map((i) => i.id));
  const sublineas: ResultadoSublinea[] = resultadosPorSublinea(ing, opts.generales.filter((g) => en(g.fecha)), opts.gastosEvento.filter((g) => ids.has(g.ingresoId)));
  const pct = porcentajesVigentes(opts.porcentajes, t.fin);
  const etiqueta = conceptoReparto(t.etiqueta);
  const filas: FilaSocio[] = opts.socios.filter((s) => s.activo !== false).map((s) => {
    const porSublinea = Object.fromEntries(SUBLINEAS.map((sl) => [sl.id, r2(sublineas.find((x) => x.id === sl.id)!.beneficio * (pct[sl.id].get(s.id) ?? 0) / 100)])) as Record<SublineaId, number>;
    const corresponde = r2(Object.values(porSublinea).reduce((a, b) => a + b, 0));
    // Retirado del trimestre: repartos con fecha dentro del trimestre o registrados con su etiqueta («Reparto T3 2026»).
    const retirado = r2(opts.movimientos.filter((m) => m.socioId === s.id && m.tipo === 'reparto_beneficio_cobrado' && (en(m.fecha) || m.concepto?.trim() === etiqueta)).reduce((a, m) => a + m.cantidad, 0));
    return { socio: s, porSublinea, corresponde, retirado, pendiente: r2(Math.max(0, corresponde - retirado)) };
  }).filter((f) => f.corresponde !== 0 || f.retirado !== 0 || SUBLINEAS.some((sl) => pct[sl.id].has(f.socio.id)));
  const beneficio = r2(sublineas.reduce((a, s) => a + s.beneficio, 0));
  const pendienteTotal = r2(filas.reduce((a, f) => a + f.pendiente, 0));
  const maximo = opts.saldoCaja === null ? 0 : r2(Math.max(0, opts.saldoCaja - opts.colchon));
  const sumaPct = Object.fromEntries(SUBLINEAS.map((s) => [s.id, r2([...pct[s.id].values()].reduce((a, b) => a + b, 0))])) as Record<SublineaId, number>;
  return { ...t, sublineas, beneficio, filas, pendienteTotal, maximo, cabe: pendienteTotal <= maximo, sumaPct, conceptoReparto: etiqueta };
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
