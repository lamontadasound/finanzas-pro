// Facturas ↔ eventos de La Montada: sugerencias para vincular y diferencia
// entre lo facturado (sin IVA) y el importe del evento.
import type { Cliente, Factura, Ingreso } from '../types';
import { facturaEsDe } from './eventoCliente';
import { diasEntre } from './caja';

const norm = (s?: string) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(s\.?l\.?u?|s\.?a\.?|sociedad limitada|n\.?v\.?|sucursal en espana)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const palabras = (s: string) => new Set(norm(s).split(' ').filter((w) => w.length > 2));

/** Parecido entre dos nombres de cliente (0 a 1). */
export function parecidoCliente(a: string, b: string): number {
  const x = palabras(a), y = palabras(b);
  if (!x.size || !y.size) return 0;
  const comunes = [...x].filter((w) => y.has(w)).length;
  return comunes / Math.min(x.size, y.size);
}

export interface Sugerencia { ingreso: Ingreso; puntos: number; motivos: string[] }

/** Eventos que pueden corresponder a una factura, de más a menos probable. */
export function sugerirEventos(f: Pick<Factura, 'cliente' | 'baseImponible' | 'fecha' | 'fechaEvento'>, eventos: Ingreso[], max = 5): Sugerencia[] {
  const ref = (f.fechaEvento || f.fecha || '').slice(0, 10);
  return eventos.map((i) => {
    const motivos: string[] = [];
    let puntos = 0;
    const pc = Math.max(parecidoCliente(f.cliente, i.cliente), parecidoCliente(f.cliente, i.concepto));
    if (pc >= 0.5) { puntos += 3 * pc; motivos.push('mismo cliente'); }
    const dif = Math.abs((f.baseImponible || 0) - (i.baseImponible || 0));
    if (dif < 0.5) { puntos += 3; motivos.push('mismo importe'); }
    else if (i.baseImponible > 0 && dif / i.baseImponible <= 0.1) { puntos += 1; motivos.push('importe parecido'); }
    if (ref && i.fechaEvento) {
      const d = Math.abs(diasEntre(i.fechaEvento.slice(0, 10), ref));
      if (d <= 7) { puntos += 1.5; motivos.push('misma semana'); } else if (d <= 45) puntos += 0.5;
    }
    return { ingreso: i, puntos, motivos };
  }).filter((s) => s.puntos >= 2).sort((a, b) => b.puntos - a.puntos).slice(0, max);
}

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
/** Facturado sin IVA de un evento y diferencia con su importe sin IVA (0 = cuadra). */
export function diferenciaFacturado(i: Pick<Ingreso, 'baseImponible'>, facturas: Pick<Factura, 'baseImponible' | 'estado'>[]) {
  const facturado = r2(facturas.filter((f) => f.estado !== 'anulada' && f.estado !== 'borrador').reduce((a, f) => a + (f.baseImponible || 0), 0));
  return { facturado, diferencia: r2(facturado - (i.baseImponible || 0)) };
}

/** Lo que se rellena en el evento al enlazarle una factura: número, fecha y cliente (con su ficha). */
export function datosDeFactura(f: Factura, form: Partial<Ingreso>, fichas: Cliente[] | null, enlazadas: Pick<Factura, 'id' | 'numero'>[] = []): Partial<Ingreso> {
  const ficha = fichas?.find((c) => facturaEsDe(f, c)), anterior = fichas?.find((c) => c.id === form.clienteId);
  const sinNombre = !form.cliente?.trim() || form.cliente === anterior?.nombre;
  return {
    facturaEmitida: true, sinFactura: false, fechaFactura: f.fecha?.slice(0, 10),
    numeroFactura: [...enlazadas.filter((x) => x.id !== f.id).map((x) => x.numero), f.numero].join(', '),
    ...(ficha && { clienteId: ficha.id }), ...(sinNombre && { cliente: ficha?.nombre ?? f.cliente }), ...(!form.concepto?.trim() && { concepto: f.concepto }),
  };
}
