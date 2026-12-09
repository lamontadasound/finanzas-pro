// Cierre de eventos: un evento solo se puede cerrar cuando no le falta nada.
import type { GastoEvento, Ingreso } from '../types';
import { cobradoDe } from './contabilidad';
import { cobrosDeIngreso } from './cobros';

const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);

/**
 * Lo que le falta a un evento para poder cerrarse (vacío = se puede cerrar).
 * `facturas` = número de facturas emitidas (no borradores ni anuladas) ligadas al evento.
 */
export function faltasParaCerrar(i: Ingreso, gastosEvento: GastoEvento[], facturas: number): string[] {
  const faltas: string[] = [];
  if (!(i.total > 0)) faltas.push('Importe a 0');
  const pendiente = Math.round((i.total - cobradoDe(i)) * 100) / 100;
  if (pendiente > 0.01) faltas.push(`Faltan ${eur(pendiente)} por cobrar`);
  const cobros = cobrosDeIngreso(i);
  const sinFecha = cobros.filter((c) => c.sinFecha).length, sinMetodo = cobros.filter((c) => !c.metodo).length;
  if (sinFecha) faltas.push(sinFecha === 1 ? 'Un cobro sin fecha' : `${sinFecha} cobros sin fecha`);
  if (sinMetodo) faltas.push(sinMetodo === 1 ? 'Un cobro sin método de pago' : `${sinMetodo} cobros sin método de pago`);
  const gastos = gastosEvento.filter((g) => g.ingresoId === i.id);
  const incompletos = gastos.filter((g) => !g.fecha || !(g.importe > 0 || (g.totalConIva ?? 0) > 0) || g.porcentajeIVA == null || !g.estadoPago).length;
  if (incompletos) faltas.push(incompletos === 1 ? 'Un gasto sin fecha, importe, IVA o estado de pago' : `${incompletos} gastos sin fecha, importe, IVA o estado de pago`);
  if (facturas === 0 && !(i.sinFactura && i.motivoSinFactura?.trim())) faltas.push(i.sinFactura ? 'Falta el motivo de «No factura»' : 'Falta la factura (o marcar «No factura» con motivo)');
  return faltas;
}

export const estaCerrado = (i: Pick<Ingreso, 'estadoCierre'>) => i.estadoCierre === 'cerrado';
