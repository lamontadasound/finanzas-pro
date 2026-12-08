// Sublíneas de La Montada. Cada tipo de evento pertenece a una:
// Casino → casino · Instalación → instalaciones · el resto → principal (se muestra como «Audiovisual»).
// Los gastos de evento van con su evento; los gastos generales no tienen
// sublínea y se reparten en proporción a los ingresos sin IVA de cada una.
import type { Gasto, GastoEvento, Ingreso } from '../types';
import { gastoEventoSinIVA } from './ingresoRentabilidad';

export const SUBLINEAS = [
  { id: 'principal', label: 'Audiovisual', color: '#d99a00' },
  { id: 'casino', label: 'Casino', color: '#7a2e4a' },
  { id: 'instalaciones', label: 'Instalaciones', color: '#2f6f8f' },
] as const;
export type SublineaId = (typeof SUBLINEAS)[number]['id'];
export type FiltroSublinea = SublineaId | 'todas';
export const labelSublinea = (id: SublineaId) => SUBLINEAS.find((s) => s.id === id)!.label;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
export function sublineaDeTipo(tipoEvento?: string): SublineaId {
  const t = norm(tipoEvento ?? '');
  if (t === 'casino') return 'casino';
  if (t === 'instalacion' || t === 'instalaciones') return 'instalaciones';
  return 'principal';
}
export const sublineaDeIngreso = (i: Pick<Ingreso, 'tipoEvento'>) => sublineaDeTipo(i.tipoEvento);

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;

export interface ResultadoSublinea { id: SublineaId; label: string; color: string; eventos: number; ingresos: number; costeEventos: number; generales: number; gastos: number; beneficio: number }

/**
 * Ingresos, gastos y beneficio de cada sublínea en un periodo.
 * `ingresos` y `generales` ya vienen filtrados por el periodo; los gastos de
 * evento se toman de los eventos de esos ingresos.
 */
export function resultadosPorSublinea(ingresos: Ingreso[], generales: Pick<Gasto, 'baseImponible'>[], gastosEvento: GastoEvento[]): ResultadoSublinea[] {
  const sub = new Map(ingresos.map((i) => [i.id, sublineaDeIngreso(i)]));
  const base = Object.fromEntries(SUBLINEAS.map((s) => [s.id, { eventos: 0, ingresos: 0, costeEventos: 0 }])) as Record<SublineaId, { eventos: number; ingresos: number; costeEventos: number }>;
  for (const i of ingresos) { const b = base[sub.get(i.id)!]; b.eventos++; b.ingresos += i.baseImponible; }
  for (const g of gastosEvento) { const s = sub.get(g.ingresoId); if (s) base[s].costeEventos += gastoEventoSinIVA(g); }
  const totalGenerales = generales.reduce((a, g) => a + (g.baseImponible || 0), 0);
  const totalIngresos = SUBLINEAS.reduce((a, s) => a + Math.max(0, base[s.id].ingresos), 0);
  return SUBLINEAS.map((s) => {
    const b = base[s.id];
    // Sin ingresos en el periodo, todos los generales caen en la principal.
    const cuota = totalIngresos > 0 ? Math.max(0, b.ingresos) / totalIngresos : s.id === 'principal' ? 1 : 0;
    const gen = totalGenerales * cuota;
    return { ...s, eventos: b.eventos, ingresos: r2(b.ingresos), costeEventos: r2(b.costeEventos), generales: r2(gen), gastos: r2(b.costeEventos + gen), beneficio: r2(b.ingresos - b.costeEventos - gen) };
  });
}
