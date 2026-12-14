// Aportaciones de capital de los socios pagadas con una factura o un ingreso:
// ese dinero es capital del socio, no una venta. El ingreso ligado no cuenta
// como ingreso del negocio; el IVA de la factura sí cuenta en el IVA.
import type { Factura, Ingreso, MovimientoSocio } from '../types';

const ES_APORTACION = new Set(['aportacion_personal', 'adelanto_socio']);
export const esAportacion = (m: Pick<MovimientoSocio, 'tipo'>) => ES_APORTACION.has(m.tipo);

/** Ids de ingresos que son en realidad aportaciones de capital. */
export const ingresosDeCapital = (movs: MovimientoSocio[]) => new Set(movs.filter((m) => esAportacion(m) && m.ingresoId).map((m) => m.ingresoId!));
/** Ids de facturas que documentan aportaciones de capital. */
export const facturasDeCapital = (movs: MovimientoSocio[]) => new Set(movs.filter((m) => esAportacion(m) && m.facturaId).map((m) => m.facturaId!));

/** Quita de los ingresos del negocio los que son aportaciones de capital. */
export const sinCapital = <T extends Pick<Ingreso, 'id'>>(ingresos: T[], movs: MovimientoSocio[]) => {
  const fuera = ingresosDeCapital(movs);
  return fuera.size ? ingresos.filter((i) => !fuera.has(i.id)) : ingresos;
};

/**
 * IVA que hay que sumar al IVA de La Montada por facturas de aportaciones de
 * capital (no están como ingreso, pero su IVA se declara). `en` filtra por fecha.
 */
export function ivaFacturasDeCapital(facturas: Factura[], movs: MovimientoSocio[], en: (fecha: string) => boolean, ingresosContados: Set<string>) {
  const ids = facturasDeCapital(movs);
  return Math.round(facturas.filter((f) => ids.has(f.id) && f.estado !== 'anulada' && f.estado !== 'borrador' && en(f.fecha) && !(f.ingresoId && ingresosContados.has(f.ingresoId)))
    .reduce((a, f) => a + (f.importeIVA || 0), 0) * 100) / 100;
}
