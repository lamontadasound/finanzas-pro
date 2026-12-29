// Gastos que se repiten: cuánto suman al mes y cuáles faltan por pasar.
import type { MovPersonal } from './personal';
import { mesAnterior } from './personal';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100 || 0;
export interface GastoFijo { id: string; nombre: string; importe: number; cadaMeses: number; /** Un día en que se cobra: de ahí salen los demás. */ cobro: string; categoria: string; cuentaId?: string }
export const CADA: { value: number; label: string }[] = [{ value: 1, label: 'Cada mes' }, { value: 2, label: 'Cada 2 meses' }, { value: 3, label: 'Cada 3 meses' }, { value: 6, label: 'Cada 6 meses' }, { value: 12, label: 'Cada año' }];
export const mapFijo = (r: Record<string, unknown>): GastoFijo => ({ id: String(r.id), nombre: String(r.nombre), importe: Number(r.importe), cadaMeses: Number(r.cada_meses), cobro: String(r.cobro).slice(0, 10), categoria: String(r.categoria), cuentaId: r.cuenta_id ? String(r.cuenta_id) : undefined });

export const alMes = (f: GastoFijo) => r2(f.importe / f.cadaMeses);
export const totalAlMes = (fs: GastoFijo[]) => r2(fs.reduce((a, f) => a + f.importe / f.cadaMeses, 0));
/** Día en que toca en ese mes, o nada si ese mes no se cobra. */
export function tocaEn(f: GastoFijo, mes: string): string | undefined {
  const [y, m] = mes.split('-').map(Number), [cy, cm, cd] = f.cobro.split('-').map(Number), n = (y - cy) * 12 + m - cm;
  if (n < 0 || n % f.cadaMeses) return undefined;
  return `${mes}-${String(Math.min(cd, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, '0')}`;
}
export const pagadoEn = (f: GastoFijo, movs: MovPersonal[], mes: string) => movs.some((x) => x.gastoFijoId === f.id && x.fecha.startsWith(mes));
/** Los de este mes que aún no están apuntados. */
export const faltanEn = (fs: GastoFijo[], movs: MovPersonal[], mes: string) => fs.filter((f) => tocaEn(f, mes) && !pagadoEn(f, movs, mes));
/** Siguiente cobro sin apuntar, desde este mes. */
export function siguiente(f: GastoFijo, movs: MovPersonal[], hoy: string): string {
  const mes = hoy.slice(0, 7);
  for (let k = 0; k <= 12; k++) { const x = mesAnterior(mes, -k), d = tocaEn(f, x); if (d && !pagadoEn(f, movs, x)) return d; }
  return f.cobro;
}
