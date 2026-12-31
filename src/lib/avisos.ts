// Avisos de La Montada para la campana y el Resumen.
import { ultimoDia } from './fechasEvento';
import type { Factura, Gasto, GastoEvento, Ingreso } from '../types';
import { diferenciaFacturado } from './facturaEventos';
import { pendienteDe } from './contabilidad';
import { cobrosDeIngreso } from './cobros';
import { estaCerrado } from './cierreEvento';
import { diasEntre } from './caja';
import { diasSinEscribir, fechaBorrado, nombreLead, seBorraPronto, tocaEscribir } from './crm';
import type { Lead } from './soundLeads';

export type TipoAviso = 'cobro_vencido' | 'gasto_pendiente' | 'importe_cero' | 'cobro_fecha' | 'evento_abierto' | 'factura_diferencia' | 'lead_volver' | 'lead_borrado';
export interface Aviso { tipo: TipoAviso; id: string; titulo: string; detalle: string; dias?: number; importe?: number; ruta: string }

export const TITULOS_AVISO: Record<TipoAviso, string> = {
  lead_volver: 'Volver a escribir',
  lead_borrado: 'Leads cuyos datos se borran pronto',
  cobro_vencido: 'Cobros vencidos',
  gasto_pendiente: 'Gastos pendientes de pago (más de 15 días)',
  importe_cero: 'Eventos con importe 0',
  cobro_fecha: 'Cobros sin fecha o con fecha futura',
  evento_abierto: 'Eventos pasados sin cerrar (3 días o más)',
  factura_diferencia: 'Facturado distinto del importe del evento',
};

const activo = (i: Ingreso) => i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto';
const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const dias = (n: number) => (n === 1 ? '1 día' : `${n} días`);

export function calcularAvisos(o: { ingresos: Ingreso[]; gastos: Gasto[]; gastosEvento: GastoEvento[]; hoy: string; facturasDe?: (ingresoId: string) => Pick<Factura, 'baseImponible' | 'estado'>[]; rutaEventos: string; rutaGastos: string; rutaGastosEvento: string; rutaPagos: string }): Aviso[] {
  const out: Aviso[] = [];
  const ev = o.ingresos.filter(activo);
  for (const i of ev) {
    const f = ultimoDia(i);
    const nombre = `${i.concepto}${i.cliente ? ` · ${i.cliente}` : ''}`;
    const pend = pendienteDe(i);
    if (f && f < o.hoy && pend > 0.01) {
      const d = diasEntre(f, o.hoy);
      out.push({ tipo: 'cobro_vencido', id: i.id, titulo: nombre, detalle: `${eur(pend)} pendiente · ${dias(d)} de retraso`, dias: d, importe: pend, ruta: o.rutaPagos });
    }
    if (!(i.total > 0)) out.push({ tipo: 'importe_cero', id: i.id, titulo: nombre, detalle: `Evento del ${f ?? '¿?'} sin importe`, ruta: o.rutaEventos });
    for (const c of cobrosDeIngreso(i)) {
      if (c.sinFecha) out.push({ tipo: 'cobro_fecha', id: c.id, titulo: nombre, detalle: `${c.tipo} de ${eur(c.importe)} cobrado sin fecha`, ruta: o.rutaEventos });
      else if (c.fecha.slice(0, 10) > o.hoy) out.push({ tipo: 'cobro_fecha', id: c.id, titulo: nombre, detalle: `${c.tipo} de ${eur(c.importe)} marcado como cobrado el ${c.fecha.slice(0, 10)} (fecha futura)`, ruta: o.rutaEventos });
    }
    const fs = o.facturasDe?.(i.id) ?? [];
    if (fs.length) {
      const d = diferenciaFacturado(i, fs);
      if (Math.abs(d.diferencia) > 0.01) out.push({ tipo: 'factura_diferencia', id: i.id, titulo: nombre, detalle: `Facturado ${eur(d.facturado)} sin IVA y el evento es de ${eur(i.baseImponible)} (diferencia ${eur(d.diferencia)})`, importe: d.diferencia, ruta: o.rutaEventos });
    }
    if (f && !estaCerrado(i)) {
      const d = diasEntre(f, o.hoy);
      if (d >= 3) out.push({ tipo: 'evento_abierto', id: i.id, titulo: nombre, detalle: `Pasó hace ${dias(d)} y sigue abierto`, dias: d, ruta: o.rutaEventos });
    }
  }
  const viejo = (fecha?: string) => !!fecha && diasEntre(fecha.slice(0, 10), o.hoy) > 15;
  for (const g of o.gastos) if (g.estadoPago === 'pendiente' && viejo(g.fecha))
    out.push({ tipo: 'gasto_pendiente', id: g.id, titulo: g.concepto, detalle: `${eur(g.total)} · gasto general del ${g.fecha} (${dias(diasEntre(g.fecha.slice(0, 10), o.hoy))})`, dias: diasEntre(g.fecha.slice(0, 10), o.hoy), importe: g.total, ruta: o.rutaGastos });
  for (const g of o.gastosEvento) if (g.estadoPago === 'pendiente' && viejo(g.fecha))
    out.push({ tipo: 'gasto_pendiente', id: g.id, titulo: g.concepto, detalle: `${eur(g.totalConIva ?? g.importe)} · gasto de evento del ${g.fecha} (${dias(diasEntre(g.fecha.slice(0, 10), o.hoy))})`, dias: diasEntre(g.fecha.slice(0, 10), o.hoy), importe: g.totalConIva ?? g.importe, ruta: o.rutaGastosEvento });
  return out.sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0));
}

export const agruparAvisos = (as: Aviso[]) =>
  (Object.keys(TITULOS_AVISO) as TipoAviso[]).map((t) => ({ tipo: t, titulo: TITULOS_AVISO[t], avisos: as.filter((a) => a.tipo === t) })).filter((g) => g.avisos.length);

/** Avisos del CRM. Con `persona`, solo los suyos; sin ella, todos. */
export function avisosLeads(leads: Lead[], hoy: string, inicio: string | null, ruta: string, persona?: string): Aviso[] {
  return leads.filter((l) => !persona || l.contacto === persona).flatMap((l): Aviso[] => {
    const quien = l.contacto ? `atiende ${l.contacto}` : 'sin asignar', d = diasSinEscribir(l, hoy);
    if (tocaEscribir(l, hoy)) return [{ tipo: 'lead_volver', id: l.id, titulo: `Volver a escribir a ${nombreLead(l)}`, detalle: `${dias(d)} sin escribirle · ${quien}`, dias: d, ruta: `${ruta}?vista=volver` }];
    if (seBorraPronto(l, hoy, inicio)) return [{ tipo: 'lead_borrado', id: l.id, titulo: nombreLead(l), detalle: `Sus datos personales se borran el ${fechaBorrado(l, inicio)} · ${quien}`, ruta }];
    return [];
  }).sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0));
}
