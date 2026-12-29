import type { Cliente } from '../types';
import { cargarCRM, type FichaCRM } from './crmSound';
import { esNif, fichaPorNombre, normalizarNif } from './eventoCliente';
import { supabase } from './supabase';

export type DatosCliente = Pick<Cliente, 'nombre'> & Partial<Pick<Cliente, 'nifCif' | 'direccion' | 'email' | 'telefono'>>;

/** Crea una ficha en la Base de datos de La Montada y devuelve su id. */
export async function crearFicha(nombre: string): Promise<string> {
  const { data, error } = await supabase.rpc('crear_carpeta_sound', { p_nombre: nombre.trim() });
  if (error || !data) throw new Error('No se ha podido crear la ficha en la Base de datos.');
  return String(data);
}

/** Ficha a la que pertenecen estos datos: manda el NIF; después la ficha elegida y, por último, el nombre exacto. */
export function buscarFicha(datos: DatosCliente, fichas: FichaCRM[], elegida?: string): FichaCRM | undefined {
  const nif = normalizarNif(datos.nifCif);
  const choca = (f: FichaCRM) => { const suyo = normalizarNif(f.cliente.nifCif); return esNif(nif) && esNif(suyo) && nif !== suyo; };
  const e = fichas.find((f) => f.cliente_id === elegida);
  if (e && !choca(e)) return e;
  if (esNif(nif)) { const porNif = fichas.filter((f) => normalizarNif(f.cliente.nifCif) === nif); if (porNif.length) return porNif[0]; }
  const id = fichaPorNombre(datos.nombre, fichas.map((f) => f.cliente))?.id;
  const n = fichas.find((f) => f.cliente_id === id);
  return n && !choca(n) ? n : undefined;
}

/** Deja al cliente de una factura en la Base de datos: usa su ficha o la crea, y solo rellena lo que esté vacío. */
export async function guardarClienteEnBase(datos: DatosCliente, elegida?: string): Promise<{ id: string; nombre: string; nueva: boolean }> {
  let fichas = await cargarCRM();
  let ficha = buscarFicha(datos, fichas, elegida);
  const nueva = !ficha;
  if (!ficha) {
    const id = await crearFicha(datos.nombre);
    fichas = await cargarCRM();
    ficha = fichas.find((f) => f.cliente_id === id);
    if (!ficha) throw new Error('No se ha podido abrir la ficha nueva.');
  }
  const c = ficha.cliente, falta = (['nifCif', 'direccion', 'email', 'telefono'] as const).filter((k) => !c[k]?.trim() && datos[k]?.trim());
  if (falta.length) {
    const cliente = { ...c, ...Object.fromEntries(falta.map((k) => [k, datos[k]!.trim()])) };
    const { error } = await supabase.rpc('guardar_carpeta_sound', {
      p_id: ficha.cliente_id,
      p_datos: { ...cliente, contacto_nombre: ficha.contacto_nombre, tipo_servicio: ficha.tipo_servicio, fecha_evento: ficha.fecha_evento || null, ubicacion_evento: ficha.ubicacion_evento || null },
      p_etapa: ficha.etapa, p_accion: ficha.proxima_accion, p_fecha: ficha.fecha_seguimiento || null, p_notas: ficha.notas,
    });
    if (error) throw new Error('La ficha existe, pero no se han podido completar sus datos.');
  }
  return { id: ficha.cliente_id, nombre: c.nombre, nueva };
}
