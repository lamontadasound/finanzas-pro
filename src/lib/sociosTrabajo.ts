// Gastos que son pagos a un socio por su trabajo (DJ, técnico, montador…).
// Se marcan con socios.id; aquí se reconoce al socio por el concepto o el proveedor.
import type { Gasto, GastoEvento, Socio } from '../types';

/** Otros nombres con los que aparece cada socio en conceptos y proveedores. */
export const ALIAS_SOCIOS: Record<string, string[]> = {
  julia: ['julia', 'julia centeno'],
  rodrigo: ['rodrigo'],
  edu: ['edu', 'eduma', 'eduardo'],
  marco: ['marco', 'marco regidor'],
};
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Socio de La Montada cuyo nombre aparece como palabra en el texto, si solo hay uno. */
export function socioEnTexto(texto: string | undefined, socios: Pick<Socio, 'id' | 'nombre'>[]): Pick<Socio, 'id' | 'nombre'> | undefined {
  const t = ` ${norm(texto ?? '').replace(/[^a-z0-9]+/g, ' ')} `;
  if (!t.trim()) return undefined;
  const hits = socios.filter((s) => {
    const alias = ALIAS_SOCIOS[norm(s.nombre).trim()] ?? [norm(s.nombre).trim()];
    return alias.some((a) => t.includes(` ${a} `));
  });
  return hits.length === 1 ? hits[0] : undefined;
}

export const sociosMontada = (socios: Socio[]) =>
  socios.filter((s) => (s.lineaNegocio ?? 'montada_sound') === 'montada_sound' && s.activo !== false);

type ConSocio = Pick<Gasto, 'socioId' | 'fecha' | 'baseImponible'> | Pick<GastoEvento, 'socioId' | 'fecha' | 'baseImponible' | 'importe' | 'importeIVA'>;
const baseDe = (g: ConSocio) => ('importe' in g && g.baseImponible == null ? g.importe - (g.importeIVA ?? 0) : g.baseImponible ?? 0);

/** Lo cobrado por cada socio por trabajar (sin IVA) entre dos fechas, incluidas. */
export function cobradoPorTrabajo(gastos: ConSocio[], desde: string, hasta: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of gastos) {
    if (!g.socioId || !g.fecha) continue;
    const f = g.fecha.slice(0, 10);
    if (f < desde || f > hasta) continue;
    out.set(g.socioId, Math.round(((out.get(g.socioId) ?? 0) + baseDe(g)) * 100) / 100);
  }
  return out;
}
