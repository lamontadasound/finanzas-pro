// Cierre de eventos: un evento se puede cerrar cuando el cliente lo ha pagado todo.
// Lo demás que falte (factura, método de un cobro, gastos a medias) se avisa, pero no lo impide.
import { ultimoDia } from './fechasEvento';
import type { GastoEvento, Ingreso } from '../types';
import { cobradoDe } from './contabilidad';
import { cobrosDeIngreso } from './cobros';

const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);

/** Dónde se arregla cada cosa que falta. */
export type CampoCierre = 'importe' | 'cobros' | 'gastos' | 'factura';
export interface Falta { texto: string; campo: CampoCierre; gastoId?: string }

/** Un gasto de evento está completo con fecha, importe, estado de pago e IVA indicado («Sin IVA» vale). */
export const gastoCompleto = (g: GastoEvento) => !!g.fecha && (g.importe > 0 || (g.totalConIva ?? 0) > 0) && !!g.estadoPago && (g.porcentajeIVA != null || !!g.sinIva);

/** Lo que impide cerrar un evento: que no tenga importe o que quede dinero por cobrar. */
export function faltasDetalladas(i: Ingreso): Falta[] {
  const faltas: Falta[] = [];
  if (!(i.total > 0)) faltas.push({ texto: 'Importe a 0', campo: 'importe' });
  const pendiente = Math.round((i.total - cobradoDe(i)) * 100) / 100;
  if (pendiente > 0.01) faltas.push({ texto: `Faltan ${eur(pendiente)} por cobrar`, campo: 'cobros' });
  return faltas;
}
export const faltasParaCerrar = (i: Ingreso): string[] => faltasDetalladas(i).map((f) => f.texto);

/**
 * Datos sin completar de un evento. No impiden cerrarlo.
 * `facturas` = número de facturas emitidas (no borradores ni anuladas) ligadas al evento.
 */
export function pendientesDeCompletar(i: Ingreso, gastosEvento: GastoEvento[], facturas: number): Falta[] {
  const faltas: Falta[] = [];
  const cobros = cobrosDeIngreso(i);
  const sinFecha = cobros.filter((c) => c.sinFecha).length, sinMetodo = cobros.filter((c) => !c.metodo).length;
  if (sinFecha) faltas.push({ texto: sinFecha === 1 ? 'Un cobro sin fecha' : `${sinFecha} cobros sin fecha`, campo: 'cobros' });
  if (sinMetodo) faltas.push({ texto: sinMetodo === 1 ? 'Un cobro sin método de pago' : `${sinMetodo} cobros sin método de pago`, campo: 'cobros' });
  const incompletos = gastosEvento.filter((g) => g.ingresoId === i.id && !gastoCompleto(g));
  if (incompletos.length) faltas.push({ texto: incompletos.length === 1 ? 'Un gasto sin fecha, importe, IVA o estado de pago' : `${incompletos.length} gastos sin fecha, importe, IVA o estado de pago`, campo: 'gastos', gastoId: incompletos[0].id });
  if (facturas === 0 && !(i.sinFactura && i.motivoSinFactura?.trim())) faltas.push({ texto: i.sinFactura ? 'Falta el motivo de «No factura»' : 'Falta la factura (o marcar «No factura» con motivo)', campo: 'factura' });
  return faltas;
}

export const estaCerrado = (i: Pick<Ingreso, 'estadoCierre'>) => i.estadoCierre === 'cerrado';

/** Recordatorios de eventos sin cerrar para un usuario. */
export const DIAS_RECORDATORIO = 3, DIAS_AVISO_JULIA = 15;
export interface Recordatorio { ingreso: Ingreso; dias: number; numero: number; faltas: string[]; motivo: 'responsable' | 'julia' | 'sin_responsable' }
/**
 * A los 3 días de la fecha del evento, si sigue abierto, avisa al socio que lo
 * lleva (y se repite cada 3 días: `numero` = recordatorio nº). A los 15 días
 * también a Julia. Los eventos sin responsable le llegan a Julia desde el día 3.
 */
export function recordatoriosCierre(o: { ingresos: Ingreso[]; hoy: string; socioUsuario?: string; esJulia: boolean; dias: (a: string, b: string) => number }): Recordatorio[] {
  const out: Recordatorio[] = [];
  for (const i of o.ingresos) {
    if (estaCerrado(i) || !i.fechaEvento || i.estadoPago === 'cancelado' || i.estadoPago === 'presupuesto') continue;
    const dias = o.dias(ultimoDia(i), o.hoy);
    if (dias < DIAS_RECORDATORIO) continue;
    const mio = !!o.socioUsuario && i.responsableSocioId === o.socioUsuario;
    const motivo = mio ? 'responsable' : o.esJulia && !i.responsableSocioId ? 'sin_responsable' : o.esJulia && dias >= DIAS_AVISO_JULIA ? 'julia' : null;
    if (!motivo) continue;
    out.push({ ingreso: i, dias, numero: Math.floor((dias - DIAS_RECORDATORIO) / 3) + 1, faltas: faltasParaCerrar(i), motivo });
  }
  return out.sort((a, b) => b.dias - a.dias);
}

/** Cierre en bloque: separa los eventos que ya se pueden cerrar de los que no, con lo que les falta. */
export function clasificarCierre(ingresos: Ingreso[]) {
  const listos: Ingreso[] = [], noListos: { ingreso: Ingreso; faltas: string[] }[] = [];
  for (const i of ingresos) {
    if (estaCerrado(i)) continue;
    const faltas = faltasParaCerrar(i);
    if (faltas.length) noListos.push({ ingreso: i, faltas }); else listos.push(i);
  }
  return { listos, noListos };
}
