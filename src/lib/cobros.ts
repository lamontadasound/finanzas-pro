// ── Ingresos por fecha de cobro (criterio de caja) ──────────────────────────
// Cada evento se descompone en los cobros reales que ha tenido, fechados el
// día en que entró el dinero: reservas con su fecha de cobro y el resto con
// la fecha de pago. Así una reserva de un evento de 2028 cobrada en 2026
// cuenta en 2026. Los importes cuadran con cobradoDe(): nunca se inventa dinero.
import type { Ingreso, PaymentMethod } from '../types';
import { cobradoDe, estadoPagoDesdeCobrado, totalReservasDe } from './contabilidad';

export type TipoCobro = 'Reserva' | 'Segunda reserva' | 'Resto del pago' | 'Pago completo' | 'Pago parcial';

export interface Cobro {
  id: string;
  ingreso: Ingreso;
  fecha: string;
  importe: number;
  tipo: TipoCobro;
  metodo?: PaymentMethod;
  /** Sin fecha de cobro registrada: se coloca en la fecha del evento. */
  sinFecha: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function cobrosDeIngreso(i: Ingreso): Cobro[] {
  if (i.estadoPago === 'cancelado' || i.estadoPago === 'presupuesto') return [];
  const out: Cobro[] = [];
  const add = (sufijo: string, importe: number, tipo: TipoCobro, fecha: string | undefined, metodo?: PaymentMethod) => {
    if (!(importe > 0.004)) return;
    out.push({ id: `${i.id}:${sufijo}`, ingreso: i, importe: r2(importe), tipo, fecha: fecha || i.fechaEvento, metodo, sinFecha: !fecha });
  };
  if (i.tieneReserva) {
    add('r1', i.reserva ?? 0, 'Reserva', i.fechaCobroReserva, i.metodoPagoReserva);
    if (i.numeroReservas === 2) add('r2', i.reserva2 ?? 0, 'Segunda reserva', i.fechaCobroReserva2, i.metodoPagoReserva2);
  }
  const reservas = totalReservasDe(i);
  const resto = r2(cobradoDe(i) - reservas);
  const tipo: TipoCobro = i.estadoPago === 'pagado' ? (reservas > 0 ? 'Resto del pago' : 'Pago completo') : 'Pago parcial';
  add('pago', resto, tipo, i.fechaPago, i.metodoPago);
  return out;
}

export const cobrosDe = (ingresos: Ingreso[]) => ingresos.flatMap(cobrosDeIngreso).sort((a, b) => b.fecha.localeCompare(a.fecha));

// ── Apuntar un cobro nuevo en un evento (botón «Cobro» y conector) ──────────
export type PagoNuevo = 'reserva' | 'reserva2' | 'resto';
export interface DatosCobro { pago: PagoNuevo; importe: number; fecha: string; metodo?: PaymentMethod; cuenta?: string; incluyeIva?: boolean }

/** Qué cobros se pueden apuntar todavía: cada reserva solo una vez; el resto, siempre. */
export function pagosPosibles(i: Ingreso): PagoNuevo[] {
  const r1 = !!i.tieneReserva && (i.reserva ?? 0) > 0, segunda = i.numeroReservas === 2 && (i.reserva2 ?? 0) > 0;
  return [...(r1 ? [] : ['reserva' as const]), ...(r1 && !segunda ? ['reserva2' as const] : []), 'resto'];
}

/** Cambios que hay que guardar en el evento. Lanza un error si el cobro no es válido; no toca los cobros anteriores. */
export function aplicarCobro(i: Ingreso, c: DatosCobro): Partial<Ingreso> {
  if (i.estadoPago === 'cancelado' || i.estadoPago === 'presupuesto') throw new Error('Este evento está cancelado o es un presupuesto: cambia antes su estado.');
  if (i.estadoPago === 'pagado') throw new Error('Este evento ya está cobrado del todo.');
  if (!(c.importe > 0)) throw new Error('El importe tiene que ser mayor que 0.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.fecha)) throw new Error('Pon la fecha del cobro.');
  if (!pagosPosibles(i).includes(c.pago)) throw new Error(c.pago === 'reserva2' && !i.tieneReserva ? 'Primero apunta la reserva.' : 'Esa reserva ya está apuntada: edítala o apunta el resto del pago.');
  const importe = r2(c.importe);
  const patch: Partial<Ingreso> = c.pago === 'reserva'
    ? { tieneReserva: true, numeroReservas: i.numeroReservas ?? 1, reserva: importe, fechaCobroReserva: c.fecha, metodoPagoReserva: c.metodo, reservaIncluyeIva: c.incluyeIva, cuentaReserva: c.cuenta }
    : c.pago === 'reserva2'
      ? { numeroReservas: 2, reserva2: importe, fechaCobroReserva2: c.fecha, metodoPagoReserva2: c.metodo, reserva2IncluyeIva: c.incluyeIva, cuentaReserva2: c.cuenta }
      : { pagosRecibidos: r2((i.pagosRecibidos ?? 0) + importe), fechaPago: c.fecha, metodoPago: c.metodo ?? i.metodoPago, restanteIncluyeIva: c.incluyeIva, cuentaPago: c.cuenta ?? i.cuentaPago };
  const cobrado = r2(cobradoDe({ ...i, ...patch, estadoPago: 'parcial' })), total = r2(i.total);
  if (cobrado > total + 0.01) throw new Error(`Con este cobro se cobrarían ${cobrado} € y el evento es de ${total} € con IVA. Revisa el importe.`);
  return { ...patch, estadoPago: estadoPagoDesdeCobrado(total, cobrado) };
}
