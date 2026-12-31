// ── Ingresos por fecha de cobro (criterio de caja) ──────────────────────────
// Cada evento se descompone en los cobros reales que ha tenido, fechados el
// día en que entró el dinero: reservas con su fecha de cobro y el resto con
// la fecha de pago. Así una reserva de un evento de 2028 cobrada en 2026
// cuenta en 2026. Los importes cuadran con cobradoDe(): nunca se inventa dinero.
import type { Ingreso, PaymentMethod } from '../types';
import { cobradoDe, desgloseCobro, estadoPagoDesdeCobrado, ivaPorCobros, pendienteDe, reservasDe, tasaCobro, totalesEvento, totalReservasDe, type Desglose } from './contabilidad';

export type TipoCobro = 'Reserva' | 'Segunda reserva' | 'Resto del pago' | 'Pago completo' | 'Pago parcial';

export interface Cobro {
  id: string;
  ingreso: Ingreso;
  fecha: string;
  /** Lo que ha entrado (con IVA si lo lleva) y su desglose. */
  importe: number;
  base: number;
  iva: number;
  tipo: TipoCobro;
  metodo?: PaymentMethod;
  /** Sin fecha de cobro registrada: se coloca en la fecha del evento. */
  sinFecha: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Base e IVA del pago restante. Con el evento cobrado del todo, lo que falta para cuadrar con el evento. */
function desgloseResto(i: Ingreso, resto: number, rs: Desglose[]): Desglose {
  if (i.estadoPago === 'pagado') return hastaElEvento(i, resto, rs);
  if (i.restanteIncluyeIva === false) return { ...desgloseCobro(i, resto, false) };
  const base = ivaPorCobros(i) && i.restanteIncluyeIva ? r2(resto / (1 + tasaCobro(i) / 100)) : r2(desgloseCobro(i, resto).base);
  return { base, iva: r2(resto - base), total: resto };
}
const hastaElEvento = (i: Ingreso, importe: number, ya: { base: number }[]): Desglose => {
  const base = Math.min(importe, Math.max(0, r2(i.baseImponible - ya.reduce((a, c) => a + c.base, 0))));
  return { base, iva: r2(importe - base), total: importe };
};
/** Lo que falta por cobrar del evento, con su base y su IVA. */
export const desglosePendiente = (i: Ingreso): Desglose => hastaElEvento(i, r2(pendienteDe(i)), cobrosDeIngreso(i));

export function cobrosDeIngreso(i: Ingreso): Cobro[] {
  if (i.estadoPago === 'cancelado' || i.estadoPago === 'presupuesto') return [];
  const out: Cobro[] = [];
  const add = (sufijo: string, { base, iva, total: importe }: Desglose, tipo: TipoCobro, fecha: string | undefined, metodo?: PaymentMethod) => {
    if (!(importe > 0.004)) return;
    out.push({ id: `${i.id}:${sufijo}`, ingreso: i, importe: r2(importe), base: r2(base), iva: r2(iva), tipo, fecha: fecha || i.fechaEvento, metodo, sinFecha: !fecha });
  };
  const rs = reservasDe(i);
  if (i.tieneReserva) {
    add('r1', rs[0], 'Reserva', i.fechaCobroReserva, i.metodoPagoReserva);
    if (i.numeroReservas === 2) add('r2', rs[1], 'Segunda reserva', i.fechaCobroReserva2, i.metodoPagoReserva2);
  }
  const reservas = totalReservasDe(i);
  const resto = r2(cobradoDe(i) - reservas);
  const tipo: TipoCobro = i.estadoPago === 'pagado' ? (reservas > 0 ? 'Resto del pago' : 'Pago completo') : 'Pago parcial';
  add('pago', desgloseResto(i, resto, rs), tipo, i.fechaPago, i.metodoPago);
  return out;
}

export const cobrosDe = (ingresos: Ingreso[]) => ingresos.flatMap(cobrosDeIngreso).sort((a, b) => b.fecha.localeCompare(a.fecha));

// ── Apuntar un cobro nuevo en un evento (botón «Cobro» y conector) ──────────
export type PagoNuevo = 'reserva' | 'reserva2' | 'resto';
/** En La Montada `importe` es la base: «con IVA» suma el IVA del evento y eso es lo cobrado. */
export interface DatosCobro { pago: PagoNuevo; importe: number; fecha: string; metodo?: PaymentMethod; cuenta?: string; incluyeIva?: boolean }

const CLAVES = {
  reserva: ['metodoPagoReserva', 'reservaIncluyeIva', 'cuentaReserva'], reserva2: ['metodoPagoReserva2', 'reserva2IncluyeIva', 'cuentaReserva2'], resto: ['metodoPago', 'restanteIncluyeIva', 'cuentaPago'],
} as const;
/** Transferencia lleva IVA y papel no, salvo que haya factura emitida por todo el evento: entonces todo lleva IVA. */
export const llevaIva = (i: Partial<Ingreso>, metodo: PaymentMethod) => metodo !== 'efectivo' || (!!i.facturaEmitida && i.porcentajeIVA !== 0);
/** Deja un cobro sin IVA: el evento pasa a sumar solo el IVA de los cobros que lo llevan. */
export function sinIvaEnCobro(i: Partial<Ingreso>, pago: PagoNuevo): Partial<Ingreso> {
  const p: Partial<Ingreso> = { [CLAVES[pago][1]]: false };
  // Una reserva antigua sin indicar si lleva IVA se queda como está: no se adivina.
  const dudosa = i.tieneReserva && (((i.reserva ?? 0) > 0 && i.reservaIncluyeIva == null && pago !== 'reserva') || (i.numeroReservas === 2 && (i.reserva2 ?? 0) > 0 && i.reserva2IncluyeIva == null && pago !== 'reserva2'));
  if ((i.porcentajeIVA ?? 21) !== 21 || dudosa || i.facturaEmitida) return p;
  p.porcentajeIVA = 0;
  if (pago !== 'resto') p.restanteIncluyeIva = i.restanteIncluyeIva ?? true;
  return p;
}
/** Al elegir transferencia o papel: el IVA y la cuenta van solos. */
export const conMetodo = (i: Partial<Ingreso>, pago: PagoNuevo, metodo: 'transferencia' | 'efectivo'): Partial<Ingreso> => ({
  [CLAVES[pago][0]]: metodo, [CLAVES[pago][2]]: undefined, ...(llevaIva(i, metodo) ? { [CLAVES[pago][1]]: true } : sinIvaEnCobro(i, pago)),
});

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
      // pagosRecibidos acumula lo que ha entrado de verdad (con su IVA), no bases.
      : { pagosRecibidos: r2((i.pagosRecibidos ?? 0) + desgloseCobro(i, importe, c.incluyeIva).total), fechaPago: c.fecha, metodoPago: c.metodo ?? i.metodoPago, restanteIncluyeIva: c.incluyeIva, cuentaPago: c.cuenta ?? i.cuentaPago };
  // Evento al 0 %: si esta parte se cobra con IVA, ese IVA sube el total del evento.
  if (ivaPorCobros(i)) {
    if (c.pago === 'resto' && (i.pagosRecibidos ?? 0) > 0 && !!i.restanteIncluyeIva !== !!c.incluyeIva) {
      throw new Error(`El pago restante ya tiene una parte apuntada ${i.restanteIncluyeIva ? 'con' : 'sin'} IVA. Apúntalo igual o cámbialo en «Editar cobros».`);
    }
    Object.assign(patch, totalesEvento({ ...i, ...patch }));
  }
  const total = r2(patch.total ?? i.total);
  let cobrado = r2(cobradoDe({ ...i, ...patch, estadoPago: 'parcial' }));
  // Al pasar de total a base y volver puede bailar un céntimo: se ajusta para cerrar el evento justo.
  if (cobrado !== total && Math.abs(cobrado - total) < 0.015) {
    if (patch.pagosRecibidos !== undefined) patch.pagosRecibidos = r2(patch.pagosRecibidos + total - cobrado);
    cobrado = total;
  }
  if (cobrado > total + 0.01) throw new Error(`Con este cobro se cobrarían ${cobrado} € y el evento es de ${total} € con IVA. Revisa el importe: se escribe la base, sin IVA.`);
  return { ...patch, estadoPago: estadoPagoDesdeCobrado(total, cobrado) };
}
