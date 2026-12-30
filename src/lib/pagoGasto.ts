// Pago de un gasto: el día en que se cobra y la retención si es de un autónomo.
import type { Gasto, GastoEvento, PaymentMethod } from '../types';
import type { CuentaCaja } from './caja';

export const hoyISO = () => new Date().toISOString().slice(0, 10);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100 || 0;
export const RETENCION_HABITUAL = 7;

type Pago = { estadoPago?: 'pendiente' | 'pagado'; fechaPago?: string };

/** Con día de cobro manda el día: hasta que llega está pendiente y desde entonces está pagado. */
export function aplicarDiaDeCobro<T extends Pago>(g: T, hoy = hoyISO()): T {
  const dia = g.fechaPago?.slice(0, 10);
  if (!dia) return g;
  const estadoPago = dia <= hoy ? 'pagado' as const : 'pendiente' as const;
  return g.estadoPago === estadoPago ? g : { ...g, estadoPago };
}

/** Al elegir el día en el formulario. */
export const elegirDia = (dia: string | undefined, hoy = hoyISO()): Pago => (dia ? { fechaPago: dia, estadoPago: dia <= hoy ? 'pagado' : 'pendiente' } : { fechaPago: undefined });
/** Al cambiar el estado a mano: el día que lo contradiga se corrige. */
export function elegirEstado(estadoPago: Pago['estadoPago'], fechaPago: string | undefined, hoy = hoyISO()): Pago {
  if (estadoPago === 'pagado') return { estadoPago, fechaPago: fechaPago && fechaPago > hoy ? hoy : fechaPago };
  return { estadoPago, fechaPago: fechaPago && fechaPago > hoy ? fechaPago : undefined };
}

type ConRetencion = { tipoProveedor?: 'empresa' | 'autonomo'; porcentajeRetencion?: number };
/** Retención de la factura de un autónomo: porcentaje sobre la base, sin IVA. Una empresa no lleva. */
export const importeRetencion = (g: ConRetencion, base: number) => (g.tipoProveedor === 'autonomo' ? r2(base * (g.porcentajeRetencion ?? 0) / 100) : 0);
export const elegirProveedor = (tipo: ConRetencion['tipoProveedor'], pct?: number): ConRetencion => ({ tipoProveedor: tipo, porcentajeRetencion: tipo === 'autonomo' ? pct ?? RETENCION_HABITUAL : undefined });

/** Lo que sale de la cuenta: total con IVA menos la retención. */
export const aPagarGasto = (g: Gasto) => r2(g.total - importeRetencion(g, g.baseImponible));
export const aPagarGastoEvento = (g: GastoEvento) => r2((g.totalConIva ?? g.importe) - importeRetencion(g, g.baseImponible ?? g.importe - (g.importeIVA ?? 0)));

/** Al elegir la cuenta, el método acompaña: Papel es efectivo y un banco no lo es. */
export const metodoDeCuenta = (c: Pick<CuentaCaja, 'tipo'> | undefined, metodo?: PaymentMethod): { metodoPago?: PaymentMethod } =>
  !c ? {} : c.tipo === 'efectivo' ? { metodoPago: 'efectivo' } : !metodo || metodo === 'efectivo' ? { metodoPago: 'transferencia' } : {};
