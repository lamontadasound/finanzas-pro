import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../store/useStore';
import type { Factura } from '../types';

export type Enlace = { factura_id: string; ingreso_id: string };
const cuenta = (f: Factura) => f.tipo === 'emitida' && f.estado !== 'borrador' && f.estado !== 'anulada';

let cache: Enlace[] | null = null;
const oyentes = new Set<(e: Enlace[]) => void>();
/** Recarga los enlaces factura ↔ evento (tras vincular o desvincular). */
export async function recargarEnlacesFacturas() {
  const { data, error } = await supabase.from('factura_eventos').select('factura_id,ingreso_id');
  if (error) throw error;
  cache = (data ?? []) as Enlace[];
  oyentes.forEach((f) => f(cache!));
  return cache;
}

/** Facturas emitidas (ni borradores ni anuladas) de cada evento: por su enlace directo o por la tabla factura_eventos. */
export function useFacturasPorEvento() {
  const facturas = useStore((s) => s.facturas);
  const [enlaces, setEnlaces] = useState<Enlace[]>(cache ?? []);
  const [listo, setListo] = useState(cache !== null);
  useEffect(() => {
    oyentes.add(setEnlaces);
    if (cache === null) void recargarEnlacesFacturas().then(() => setListo(true)).catch(() => setListo(true));
    return () => { oyentes.delete(setEnlaces); };
  }, []);
  return useMemo(() => {
    const porId = new Map(facturas.map((f) => [f.id, f]));
    const mapa = new Map<string, Factura[]>();
    const add = (ingresoId: string, f?: Factura) => {
      if (!f) return;
      const xs = mapa.get(ingresoId) ?? [];
      if (!xs.some((x) => x.id === f.id)) xs.push(f);
      mapa.set(ingresoId, xs);
    };
    for (const f of facturas) if (f.ingresoId) add(f.ingresoId, f);
    for (const e of enlaces) add(e.ingreso_id, porId.get(e.factura_id));
    const emitidas = (ingresoId: string) => (mapa.get(ingresoId) ?? []).filter(cuenta);
    return { listo, todas: (ingresoId: string) => mapa.get(ingresoId) ?? [], emitidas, enlaces };
  }, [facturas, enlaces, listo]);
}

/** Deja la factura ligada exactamente a esos eventos (añade los que faltan y quita los que sobran). */
export async function guardarEnlacesFactura(facturaId: string, ingresoIds: string[]) {
  const { data, error } = await supabase.from('factura_eventos').select('ingreso_id').eq('factura_id', facturaId);
  if (error) throw error;
  const antes = new Set((data ?? []).map((r) => (r as { ingreso_id: string }).ingreso_id));
  const quitar = [...antes].filter((x) => !ingresoIds.includes(x));
  const poner = ingresoIds.filter((x) => !antes.has(x));
  if (quitar.length) { const r = await supabase.from('factura_eventos').delete().eq('factura_id', facturaId).in('ingreso_id', quitar); if (r.error) throw r.error; }
  if (poner.length) { const r = await supabase.from('factura_eventos').insert(poner.map((ingreso_id) => ({ factura_id: facturaId, ingreso_id }))); if (r.error) throw r.error; }
  await recargarEnlacesFacturas();
}
