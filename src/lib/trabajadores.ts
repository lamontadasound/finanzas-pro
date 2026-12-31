// Pagos a trabajadores: qué impuestos lleva cada uno y todo lo que se le ha pagado.
import type { Gasto, GastoEvento, Ingreso } from '../types';
import type { Trabajador } from './contratoTrabajador';
import { aPagarGasto, aPagarGastoEvento, RETENCION_HABITUAL } from './pagoGasto';

export type TrabajadorGasto = Pick<Trabajador, 'id' | 'nombre' | 'relacion' | 'iva' | 'retencion'>;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Autónomo: + IVA − IRPF. SL: + IVA. Alta y socio: sin IVA. */
export function impuestosDe(t: Pick<Trabajador, 'relacion' | 'iva' | 'retencion'>): { iva: number; retencion: number; tipoProveedor?: 'autonomo' | 'empresa' } {
  if (t.relacion === 'autonomo') return { iva: t.iva ?? 21, retencion: t.retencion ?? RETENCION_HABITUAL, tipoProveedor: 'autonomo' };
  if (t.relacion === 'sl') return { iva: t.iva ?? 21, retencion: 0, tipoProveedor: 'empresa' };
  return { iva: 0, retencion: 0 };
}
export function cuentasDe(t: Pick<Trabajador, 'relacion' | 'iva' | 'retencion'>, base: number) {
  const x = impuestosDe(t), iva = r2(base * x.iva / 100), irpf = r2(base * x.retencion / 100);
  return { ...x, base, importeIva: iva, irpf, total: r2(base + iva), aPagar: r2(base + iva - irpf) };
}
/** Lo que cambia en un gasto al elegir a quién se paga. */
export function datosDeTrabajador(t: TrabajadorGasto | undefined, base: number) {
  if (!t) return { trabajadorId: undefined };
  const c = cuentasDe(t, base);
  return { trabajadorId: t.id, proveedor: t.nombre, tipoProveedor: c.tipoProveedor, porcentajeRetencion: c.tipoProveedor === 'autonomo' ? c.retencion : undefined, baseImponible: base, porcentajeIVA: c.iva, importeIVA: c.importeIva, total: c.total };
}

export interface PagoTrabajador { id: string; origen: 'general' | 'evento'; fecha: string; concepto: string; evento?: string; importe: number; pagado: boolean; papel: boolean }
type Datos = { gastos: Gasto[]; gastosEvento: GastoEvento[]; ingresos: Ingreso[] };
const comoPagos = (g: Gasto[], e: GastoEvento[], ingresos: Ingreso[]): PagoTrabajador[] => [
  ...g.map((x) => ({ id: x.id, origen: 'general' as const, fecha: x.fechaPago || x.fecha, concepto: x.concepto, importe: aPagarGasto(x), pagado: x.estadoPago === 'pagado', papel: x.metodoPago === 'efectivo' })),
  ...e.map((x) => ({ id: x.id, origen: 'evento' as const, fecha: x.fechaPago || x.fecha, concepto: x.concepto, evento: ingresos.find((i) => i.id === x.ingresoId)?.concepto, importe: aPagarGastoEvento(x), pagado: x.estadoPago === 'pagado', papel: x.metodoPago === 'efectivo' })),
].sort((a, b) => b.fecha.localeCompare(a.fecha));

export const pagosDeTrabajador = (id: string, d: Datos) => comoPagos(d.gastos.filter((g) => g.trabajadorId === id), d.gastosEvento.filter((g) => g.trabajadorId === id), d.ingresos);

const limpio = (s: string) => ` ${s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** Gastos de La Montada sin trabajador que lo nombran (por su nombre completo o de pila). */
export function pagosSinEnlazar(nombre: string, d: Datos) {
  const pila = limpio(nombre).trim().split(' ')[0];
  if (!pila || pila.length < 3) return [];
  const suyo = (g: Gasto | GastoEvento) => g.area === 'montada' && !g.trabajadorId && !g.socioId && limpio(`${g.concepto} ${g.proveedor ?? ''}`).includes(` ${pila} `);
  return comoPagos(d.gastos.filter(suyo), d.gastosEvento.filter(suyo), d.ingresos);
}
export function resumenPagos(ps: PagoTrabajador[]) {
  const suma = (f: (p: PagoTrabajador) => boolean) => r2(ps.filter(f).reduce((a, p) => a + p.importe, 0));
  return { transfer: suma((p) => p.pagado && !p.papel), papel: suma((p) => p.pagado && p.papel), pagado: suma((p) => p.pagado), pendiente: suma((p) => !p.pagado) };
}
