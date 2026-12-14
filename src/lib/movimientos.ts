// Libro de movimientos de La Montada: todo el dinero que entra y sale, fila a
// fila, leído de cobros, gastos pagados y movimientos de socios. No guarda nada.
import type { Factura, Gasto, GastoEvento, Ingreso, MovimientoSocio, Socio } from '../types';
import { cobrosDeIngreso } from './cobros';
import { gastoEventoConIVA, gastoEventoSinIVA } from './ingresoRentabilidad';
import { sublineaDeIngreso, labelSublinea, type SublineaId } from './sublineas';
import { pendienteDe } from './contabilidad';

export type TipoMov = 'Entrada' | 'Salida';
export type Origen = 'cobro' | 'gasto_evento' | 'gasto_general' | 'socio';
export interface Movimiento {
  id: string; fecha: string; tipo: TipoMov; origen: Origen; origenId: string;
  concepto: string; evento?: string; eventoId?: string; contraparte?: string; categoria?: string;
  sublinea?: SublineaId; cuentaId?: string; metodo?: string; socioId?: string;
  base: number; iva: number; total: number; saldo?: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const LABEL_SOCIO: Record<string, string> = {
  aportacion_personal: 'Aportación de capital', reintegro_aportacion: 'Retirada de capital', reparto_beneficio_cobrado: 'Reparto de beneficio',
  adelanto_socio: 'Adelanto del socio', devolucion_adelanto: 'Devolución de adelanto', beneficio_reinvertido: 'Beneficio reinvertido', ajuste: 'Ajuste',
};
/** Movimientos de socios que mueven dinero de la caja: + entra, − sale, 0 no mueve caja. */
const SIGNO_SOCIO: Record<string, 1 | -1 | 0> = { aportacion_personal: 1, adelanto_socio: 1, reintegro_aportacion: -1, reparto_beneficio_cobrado: -1, devolucion_adelanto: -1, beneficio_reinvertido: 0, ajuste: 0 };

export function construirMovimientos(o: { ingresos: Ingreso[]; gastos: Gasto[]; gastosEvento: GastoEvento[]; movimientosSocios: MovimientoSocio[]; socios: Socio[]; facturas?: Factura[] }): Movimiento[] {
  const out: Movimiento[] = [];
  const ev = new Map(o.ingresos.map((i) => [i.id, i]));
  for (const i of o.ingresos) {
    const ratio = i.total > 0 ? i.baseImponible / i.total : 1;
    for (const c of cobrosDeIngreso(i)) {
      const cuentaId = c.tipo === 'Reserva' ? i.cuentaReserva : c.tipo === 'Segunda reserva' ? i.cuentaReserva2 : i.cuentaPago;
      const base = r2(c.importe * ratio);
      out.push({ id: `cobro:${c.id}`, fecha: c.fecha.slice(0, 10), tipo: 'Entrada', origen: 'cobro', origenId: i.id, concepto: `${c.tipo} · ${i.concepto}`, evento: i.concepto, eventoId: i.id, contraparte: i.cliente, categoria: i.tipoEvento, sublinea: sublineaDeIngreso(i), cuentaId, metodo: c.metodo, base, iva: r2(c.importe - base), total: r2(c.importe) });
    }
  }
  for (const g of o.gastosEvento) {
    if (g.estadoPago !== 'pagado') continue;
    const i = ev.get(g.ingresoId);
    const base = r2(gastoEventoSinIVA(g)), total = r2(gastoEventoConIVA(g));
    out.push({ id: `gev:${g.id}`, fecha: g.fecha.slice(0, 10), tipo: 'Salida', origen: 'gasto_evento', origenId: g.id, concepto: g.concepto, evento: i?.concepto, eventoId: i?.id, contraparte: g.proveedor, categoria: g.categoria, sublinea: i ? sublineaDeIngreso(i) : undefined, cuentaId: g.cuentaId, metodo: g.metodoPago, socioId: g.socioId, base, iva: r2(total - base), total });
  }
  for (const g of o.gastos) {
    if (g.estadoPago !== 'pagado') continue;
    out.push({ id: `gas:${g.id}`, fecha: (g.fechaPago || g.fecha).slice(0, 10), tipo: 'Salida', origen: 'gasto_general', origenId: g.id, concepto: g.concepto, contraparte: g.proveedor, categoria: g.categoria, cuentaId: g.cuentaId, metodo: g.metodoPago, socioId: g.socioId, base: r2(g.baseImponible), iva: r2(g.importeIVA), total: r2(g.total) });
  }
  const socios = new Map(o.socios.map((s) => [s.id, s.nombre]));
  const facturas = new Map((o.facturas ?? []).map((f) => [f.id, f]));
  for (const m of o.movimientosSocios) {
    const signo = SIGNO_SOCIO[m.tipo] ?? 0;
    // Sin efecto en caja (deuda compensada…) o pagada con un ingreso cuyo cobro ya está arriba: no se repite.
    if (!signo || !(m.cantidad > 0) || m.sinEfectoCaja || m.ingresoId || m.formaAportacion === 'trabajo' || m.estadoAportacion === 'pendiente') continue;
    // Pagada con una factura: entra la factura entera (base = capital, más su IVA).
    const fac = m.facturaId ? facturas.get(m.facturaId) : undefined;
    const iva = fac && fac.estado !== 'anulada' ? r2(fac.importeIVA || 0) : 0;
    out.push({ id: `soc:${m.id}`, fecha: m.fecha.slice(0, 10), tipo: signo > 0 ? 'Entrada' : 'Salida', origen: 'socio', origenId: m.id, concepto: `${LABEL_SOCIO[m.tipo] ?? m.tipo}${m.concepto ? ` · ${m.concepto}` : ''}`, contraparte: fac?.cliente ?? socios.get(m.socioId), categoria: LABEL_SOCIO[m.tipo], cuentaId: m.cuentaId, socioId: m.socioId, base: r2(m.cantidad), iva, total: r2(m.cantidad + iva) });
  }
  return out;
}

/**
 * Saldo acumulado fila a fila, en orden cronológico, a partir del primer saldo
 * apuntado en Caja (fecha y suma de los saldos de ese día). Antes de esa fecha
 * no hay saldo. Sin saldo en Caja, se acumula desde 0.
 */
export function conSaldo(movs: Movimiento[], inicio?: { fecha: string; importe: number }): Movimiento[] {
  const orden = [...movs].sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tipo === b.tipo ? a.id.localeCompare(b.id) : a.tipo === 'Entrada' ? -1 : 1));
  let saldo = inicio?.importe ?? 0;
  return orden.map((m) => {
    if (inicio && m.fecha <= inicio.fecha) return { ...m, saldo: undefined };
    saldo = r2(saldo + (m.tipo === 'Entrada' ? m.total : -m.total));
    return { ...m, saldo };
  });
}

export interface FiltroMov { desde?: string; hasta?: string; tipo?: TipoMov | ''; cuentaId?: string; categoria?: string; sublinea?: SublineaId | ''; socioId?: string; texto?: string }
const norm = (s?: string) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function filtrarMovimientos(movs: Movimiento[], f: FiltroMov): Movimiento[] {
  const t = norm(f.texto).trim();
  return movs.filter((m) =>
    (!f.desde || m.fecha >= f.desde) && (!f.hasta || m.fecha <= f.hasta) && (!f.tipo || m.tipo === f.tipo) &&
    (!f.cuentaId || (f.cuentaId === 'sin' ? !m.cuentaId : m.cuentaId === f.cuentaId)) && (!f.categoria || m.categoria === f.categoria) &&
    (!f.sublinea || m.sublinea === f.sublinea) && (!f.socioId || m.socioId === f.socioId) &&
    (!t || norm(`${m.concepto} ${m.evento ?? ''} ${m.contraparte ?? ''} ${m.categoria ?? ''}`).includes(t)));
}
export const totalesMov = (movs: Movimiento[]) => {
  const entradas = r2(movs.filter((m) => m.tipo === 'Entrada').reduce((a, m) => a + m.total, 0));
  const salidas = r2(movs.filter((m) => m.tipo === 'Salida').reduce((a, m) => a + m.total, 0));
  return { entradas, salidas, diferencia: r2(entradas - salidas) };
};

/** Lo que está por cobrar y por pagar, por fecha prevista. */
export function construirPendientes(o: { ingresos: Ingreso[]; gastos: Gasto[]; gastosEvento: GastoEvento[] }): Movimiento[] {
  const out: Movimiento[] = [];
  const ev = new Map(o.ingresos.map((i) => [i.id, i]));
  for (const i of o.ingresos) {
    if (i.estadoPago === 'cancelado' || i.estadoPago === 'presupuesto') continue;
    const p = r2(pendienteDe(i));
    if (p <= 0.01) continue;
    const ratio = i.total > 0 ? i.baseImponible / i.total : 1;
    out.push({ id: `pc:${i.id}`, fecha: (i.fechaCobroPrevista || i.fechaEvento).slice(0, 10), tipo: 'Entrada', origen: 'cobro', origenId: i.id, concepto: `Por cobrar · ${i.concepto}`, evento: i.concepto, eventoId: i.id, contraparte: i.cliente, categoria: i.tipoEvento, sublinea: sublineaDeIngreso(i), base: r2(p * ratio), iva: r2(p - p * ratio), total: p });
  }
  for (const g of o.gastosEvento) {
    if (g.estadoPago === 'pagado') continue;
    const i = ev.get(g.ingresoId);
    const base = r2(gastoEventoSinIVA(g)), total = r2(gastoEventoConIVA(g));
    out.push({ id: `pg:${g.id}`, fecha: g.fecha.slice(0, 10), tipo: 'Salida', origen: 'gasto_evento', origenId: g.id, concepto: g.concepto, evento: i?.concepto, eventoId: i?.id, contraparte: g.proveedor, categoria: g.categoria, sublinea: i ? sublineaDeIngreso(i) : undefined, cuentaId: g.cuentaId, socioId: g.socioId, base, iva: r2(total - base), total });
  }
  for (const g of o.gastos) {
    if (g.estadoPago === 'pagado') continue;
    out.push({ id: `pgg:${g.id}`, fecha: (g.proximaFechaPago || g.fecha).slice(0, 10), tipo: 'Salida', origen: 'gasto_general', origenId: g.id, concepto: g.concepto, contraparte: g.proveedor, categoria: g.categoria, cuentaId: g.cuentaId, socioId: g.socioId, base: r2(g.baseImponible), iva: r2(g.importeIVA), total: r2(g.total) });
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export const etiquetaSublinea = (s?: SublineaId) => (s ? labelSublinea(s) : '');
