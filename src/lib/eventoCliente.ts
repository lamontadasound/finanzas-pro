import type { Cliente, Factura, Ingreso } from '../types';
import { clienteCoincide, normalizarCliente } from './clienteNombre';

/** ¿Es de este cliente? Manda el enlace guardado; sin enlace, se compara el nombre. */
export const eventoEsDe = (i: Pick<Ingreso, 'cliente' | 'clienteId'>, cliente: Cliente, clientes: Cliente[]) =>
  i.clienteId ? i.clienteId === cliente.id : clienteCoincide(i.cliente, cliente, clientes);

/** Ficha cuyo nombre es igual al escrito, solo si hay una única. */
export const fichaPorNombre = (nombre: string, clientes: Cliente[]) => clientes.find((c) => clienteCoincide(nombre, c, clientes));

export const normalizarNif = (nif?: string | null) => (nif ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase();

export const esNif = (n: string) => n.length >= 8 && n.length <= 14 && (n.match(/\d/g)?.length ?? 0) >= 7;

/** Facturas del cliente: por ficha, por NIF/CIF o, si no hay NIF en alguna de las dos, por nombre. */
export const facturaEsDe = (f: Pick<Factura, 'cliente' | 'clienteSnapshot' | 'clienteBorrador'>, cliente: Cliente) => {
  const s = (f.clienteSnapshot ?? f.clienteBorrador) as (Partial<Cliente> & { nif_cif?: string }) | undefined;
  if (s?.id && s.id === cliente.id) return true;
  const suyo = normalizarNif(s?.nifCif || s?.nif_cif), ficha = normalizarNif(cliente.nifCif);
  // Un NIF mal copiado (p. ej. una dirección) no cuenta: entonces decide el nombre.
  if (esNif(suyo) && esNif(ficha)) return suyo === ficha;
  return !!f.cliente.trim() && normalizarCliente(f.cliente) === normalizarCliente(cliente.nombre);
};
