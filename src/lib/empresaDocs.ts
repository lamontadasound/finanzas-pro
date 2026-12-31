import { supabase } from './supabase';
export interface DocEmpresa { id: string; trabajador_id: string | null; categoria: string; nombre: string; storage_path: string; tamano: number; caduca: string | null; created_at: string }
export const CATEGORIAS_EMPRESA = ['Escrituras y estatutos', 'Fiscal', 'Seguros', 'Bancos', 'Contratos y acuerdos', 'Dossieres', 'Licencias y permisos', 'Otros'];
export const CATEGORIAS_TRABAJADOR = ['Contrato firmado', 'Fichajes', 'Facturas', 'Nóminas', 'DNI', 'Seguridad Social', 'Prevención y formación', 'Otros'];
const TIPOS: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', txt: 'text/plain', csv: 'text/csv', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip' };
export const ACEPTA = Object.keys(TIPOS).map((x) => `.${x}`).join(',');
const almacen = () => supabase.storage.from('empresa');

export async function cargarDocs(trabajadorId: string | null): Promise<DocEmpresa[]> {
  const q = supabase.from('empresa_documentos').select('*').order('created_at', { ascending: false });
  const { data, error } = await (trabajadorId ? q.eq('trabajador_id', trabajadorId) : q.is('trabajador_id', null));
  if (error) throw new Error('No se han podido cargar los documentos.');
  return data as DocEmpresa[];
}
export async function subirDoc(file: File, categoria: string, caduca: string, trabajadorId: string | null) {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!TIPOS[ext]) throw new Error(`«${file.name}» no es un formato admitido (PDF, imagen, Word, Excel, PowerPoint o ZIP).`);
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error(`«${file.name}» está vacío o pasa de 20 MB.`);
  const id = crypto.randomUUID(), storage_path = `${trabajadorId ? 'trabajadores' : 'empresa'}/${id}/archivo.${ext}`;
  const up = await almacen().upload(storage_path, file, { contentType: TIPOS[ext], upsert: false });
  if (up.error) throw new Error(`No se ha podido subir «${file.name}».`);
  const r = await supabase.from('empresa_documentos').insert({ id, trabajador_id: trabajadorId, categoria, nombre: file.name.slice(0, 250), storage_path, tamano: file.size, caduca: caduca || null });
  if (r.error) { await almacen().remove([storage_path]); throw new Error(`No se ha podido guardar «${file.name}».`); }
}
/** Enlace de un minuto: descarga con su nombre. */
export async function enlaceDoc(d: DocEmpresa) {
  const { data, error } = await almacen().createSignedUrl(d.storage_path, 60, { download: d.nombre });
  if (error || !data) throw new Error('No se ha podido abrir el documento.');
  return data.signedUrl;
}
export async function borrarDoc(d: DocEmpresa) {
  const { data, error } = await supabase.from('empresa_documentos').delete().eq('id', d.id).select('id');
  if (error || !data?.length) throw new Error('No se ha podido borrar.');
  await almacen().remove([d.storage_path]);
}
export const estadoCaducidad = (caduca: string | null, hoy: string): 'caducado' | 'pronto' | null => {
  if (!caduca) return null;
  if (caduca < hoy) return 'caducado';
  return (Date.parse(caduca) - Date.parse(hoy)) / 86_400_000 <= 30 ? 'pronto' : null;
};
