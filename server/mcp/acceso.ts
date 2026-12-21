// Única puerta de las herramientas del conector a la base de datos.
// El servidor entra con la clave secreta de Supabase, que se SALTA el RLS: por
// eso aquí se repiten en código las mismas reglas (perfil activo, permiso de
// línea, sección y registro padre) y todo queda limitado a La Montada.
// Reglas de la casa:
// - las herramientas reciben un `Acceso`, nunca el cliente de Supabase;
// - una tabla que no esté en la lista no se puede leer ni escribir;
// - no existe la operación de borrar.
import type { SupabaseClient } from '@supabase/supabase-js';

export const LINEA = 'montada_sound';
export type Accion = 'view' | 'create' | 'edit';
type Fila = Record<string, unknown>;
type Flags = { can_view: boolean; can_create: boolean; can_edit: boolean };

export interface Permisos { userId: string; activo: boolean; admin: boolean; linea: (Flags & { secciones: string[] | null }) | null; contabilidad: Flags | null }

// ── Las mismas funciones que usa el RLS (has_line_perm, has_section_perm, has_module_perm) ──
const CAMPO = { view: 'can_view', create: 'can_create', edit: 'can_edit' } as const;
const esAdmin = (p: Permisos) => p.activo && p.admin;
export const permisoLinea = (p: Permisos, a: Accion) => p.activo && (p.admin || p.linea?.[CAMPO[a]] === true);
export const permisoSeccion = (p: Permisos, seccion: string, a: Accion) => permisoLinea(p, a) && (p.admin || (!!p.linea && (p.linea.secciones === null || p.linea.secciones.includes(seccion))));
export const permisoContabilidad = (p: Permisos, a: Accion) => p.activo && (p.admin || p.contabilidad?.[CAMPO[a]] === true);

interface Regla {
  /** Secciones que dan permiso para ver; vacío = basta con la línea. */
  ver: string[];
  /** Sección que hace falta para escribir (null = basta con la línea). Sin definir = solo lectura. */
  escribir?: string | null;
  acciones?: ('create' | 'edit')[];
  /** Columna de la propia tabla que dice de qué línea es la fila. */
  columnaLinea?: string;
  contabilidad?: boolean;
}
const RESULTADOS = ['resumen', 'informes', 'resultados'];
export const REGLAS: Record<string, Regla> = {
  ingresos: { ver: ['ingresos', 'pagos', 'facturas', ...RESULTADOS], escribir: 'ingresos', acciones: ['create', 'edit'], columnaLinea: 'linea_negocio' },
  gastos: { ver: ['gastos', ...RESULTADOS], escribir: 'gastos', acciones: ['create', 'edit'], columnaLinea: 'linea_negocio' },
  gastos_evento: { ver: ['gastos_eventos', 'ingresos', ...RESULTADOS], escribir: 'gastos_eventos', acciones: ['create', 'edit'], columnaLinea: 'linea_negocio' },
  facturas: { ver: ['facturas', ...RESULTADOS], escribir: 'facturas', acciones: ['create'], columnaLinea: 'linea_negocio', contabilidad: true },
  equipo: { ver: ['inversiones', ...RESULTADOS], escribir: 'inversiones', acciones: ['create', 'edit'], columnaLinea: 'linea_negocio' },
  socios: { ver: ['reparto_socios', ...RESULTADOS], columnaLinea: 'linea_negocio' },
  movimientos_socios: { ver: ['reparto_socios', ...RESULTADOS], escribir: null, acciones: ['create', 'edit'] },
  reparto_asignaciones: { ver: ['reparto_socios', ...RESULTADOS] },
  reparto_sublineas: { ver: [] },
  cuentas_caja: { ver: [], columnaLinea: 'linea' },
  saldos_caja: { ver: [], escribir: null, acciones: ['create'] },
  ajustes_linea: { ver: [], columnaLinea: 'linea' },
  factura_eventos: { ver: [], escribir: null, acciones: ['create'] },
  sound_leads: { ver: ['crm'], escribir: 'crm', acciones: ['create', 'edit'] },
  crm_correos: { ver: ['crm'] },
  crm_config: { ver: ['crm'] },
  crm_actividades: { ver: ['crm'], escribir: 'crm', acciones: ['create'] },
  presupuestos: { ver: ['presupuestos'], escribir: 'presupuestos', acciones: ['create'], columnaLinea: 'linea_negocio' },
  sound_contracts: { ver: ['contratos'] },
  crm_sound_clientes: { ver: ['clientes'] },
};
/** Tablas que cuelgan de otra: solo se ven o tocan las filas cuyo padre es visible. */
const PADRES: Record<string, { columna: string; tabla: string; opcional?: boolean }[]> = {
  gastos_evento: [{ columna: 'ingreso_id', tabla: 'ingresos' }],
  facturas: [{ columna: 'ingreso_id', tabla: 'ingresos', opcional: true }],
  movimientos_socios: [{ columna: 'socio_id', tabla: 'socios' }, { columna: 'factura_id', tabla: 'facturas', opcional: true }, { columna: 'ingreso_id', tabla: 'ingresos', opcional: true }],
  reparto_asignaciones: [{ columna: 'movimiento_id', tabla: 'movimientos_socios' }],
  saldos_caja: [{ columna: 'cuenta_id', tabla: 'cuentas_caja' }],
  factura_eventos: [{ columna: 'factura_id', tabla: 'facturas' }, { columna: 'ingreso_id', tabla: 'ingresos' }],
};
/** Al leer, el padre que decide si la fila es de La Montada (los enlaces de capital no ocultan el movimiento). */
const PADRE_LECTURA: Record<string, string[]> = { gastos_evento: ['ingreso_id'], movimientos_socios: ['socio_id'], reparto_asignaciones: ['movimiento_id'], saldos_caja: ['cuenta_id'], factura_eventos: ['factura_id', 'ingreso_id'] };

const regla = (tabla: string): Regla => { const r = Object.hasOwn(REGLAS, tabla) ? REGLAS[tabla] : undefined; if (!r) throw new Error(`Tabla no permitida en el conector: ${tabla}`); return r; };
export const puedeVer = (p: Permisos, tabla: string) => {
  const r = regla(tabla);
  return permisoLinea(p, 'view') && (r.ver.length === 0 || r.ver.some((s) => permisoSeccion(p, s, 'view')) || (!!r.contabilidad && permisoContabilidad(p, 'view')));
};
export const puedeEscribir = (p: Permisos, tabla: string, a: 'create' | 'edit') => {
  const r = regla(tabla);
  if (r.escribir === undefined || !r.acciones?.includes(a) || !permisoLinea(p, a)) return false;
  return r.escribir === null || permisoSeccion(p, r.escribir, a) || (!!r.contabilidad && permisoContabilidad(p, a));
};
const CAMPOS_FACTURA_EMITIDA = ['numero_secuencial', 'emisor_snapshot', 'cliente_snapshot', 'drive_file_id', 'drive_folder_id', 'drive_link', 'drive_nombre_archivo', 'drive_fecha_subida', 'drive_subido_por'];

/** Permisos del dueño del token. Si algo falla no se deja pasar. */
export async function cargarPermisos(db: SupabaseClient, userId: string): Promise<Permisos> {
  const flags = 'can_view,can_create,can_edit';
  const [perfil, linea, modulo] = await Promise.all([
    db.from('profiles').select('rol,activo').eq('id', userId).maybeSingle(),
    db.from('user_line_permissions').select(`${flags},secciones`).eq('user_id', userId).eq('linea_negocio', LINEA).maybeSingle(),
    db.from('user_module_permissions').select(flags).eq('user_id', userId).eq('modulo', 'contabilidad').maybeSingle(),
  ]);
  const error = perfil.error ?? linea.error ?? modulo.error;
  if (error) throw new Error(`No se pudieron leer los permisos: ${error.message}`);
  return { userId, activo: perfil.data?.activo === true, admin: perfil.data?.rol === 'admin', linea: (linea.data as Permisos['linea']) ?? null, contabilidad: (modulo.data as Flags | null) ?? null };
}

export class Acceso {
  #db: SupabaseClient;
  #visibles = new Map<string, Promise<Set<string>>>();
  readonly permisos: Permisos;
  constructor(db: SupabaseClient, permisos: Permisos) { this.#db = db; this.permisos = permisos; }
  get #uid() { return this.permisos.userId; }

  async #todo(tabla: string, select: string, iguales: Fila): Promise<Fila[]> {
    const out: Fila[] = [];
    for (let desde = 0; ; desde += 1000) {
      let q = this.#db.from(tabla).select(select).range(desde, desde + 999);
      for (const [k, v] of Object.entries(iguales)) q = v === null ? q.is(k, null) : q.eq(k, v as never);
      const { data, error } = await q;
      if (error) throw new Error(`${tabla}: ${error.message}`);
      out.push(...((data ?? []) as unknown as Fila[]));
      if (!data || data.length < 1000) return out;
    }
  }
  /** Ids visibles de una tabla padre. */
  #ids(tabla: string): Promise<Set<string>> {
    if (!this.#visibles.has(tabla)) this.#visibles.set(tabla, this.leer(tabla, ['id', ...(PADRE_LECTURA[tabla] ?? []), ...(tabla === 'facturas' ? ['ingreso_id'] : [])].join(',')).then((xs) => new Set(xs.map((x) => String(x.id)))));
    return this.#visibles.get(tabla)!;
  }

  /** Filas de La Montada que el usuario puede ver. Sin permiso, ninguna (igual que el RLS). */
  async leer<T = Fila>(tabla: string, select = '*', iguales: Fila = {}): Promise<T[]> {
    const r = regla(tabla);
    if (!puedeVer(this.permisos, tabla)) return [];
    let filas = await this.#todo(tabla, select, { ...iguales, ...(r.columnaLinea ? { [r.columnaLinea]: LINEA } : {}) });
    for (const columna of PADRE_LECTURA[tabla] ?? []) {
      const ids = await this.#ids(PADRES[tabla].find((x) => x.columna === columna)!.tabla);
      filas = filas.filter((f) => ids.has(String(f[columna])));
    }
    // RLS parent_view: una factura colgada de un ingreso solo la ve quien ve ese ingreso.
    if (tabla === 'facturas' && !esAdmin(this.permisos) && filas.some((f) => f.ingreso_id)) {
      const ids = await this.#ids('ingresos');
      filas = filas.filter((f) => !f.ingreso_id || ids.has(String(f.ingreso_id)));
    }
    return filas as T[];
  }

  /** Comprueba permiso, línea y registros padre antes de escribir. */
  async #validar(tabla: string, fila: Fila, a: 'create' | 'edit') {
    const r = regla(tabla);
    if (!puedeEscribir(this.permisos, tabla, a)) throw new Error(`Tu usuario no tiene permiso para ${a === 'create' ? 'crear' : 'cambiar'} esto en La Montada.`);
    if (r.columnaLinea && (a === 'create' || r.columnaLinea in fila) && (fila[r.columnaLinea] ?? LINEA) !== LINEA) throw new Error('El conector solo escribe en La Montada.');
    if ('area' in fila && fila.area !== 'montada') throw new Error('El conector solo escribe en La Montada.');
    for (const p of PADRES[tabla] ?? []) {
      if (a === 'edit' && !(p.columna in fila)) continue;
      const v = fila[p.columna];
      if (v === null || v === undefined || v === '') { if (p.opcional) continue; throw new Error(`Falta ${p.columna}.`); }
      if (!(await this.#ids(p.tabla)).has(String(v))) throw new Error('El registro al que se vincula no es de La Montada o no tienes permiso.');
    }
    // El trigger que protege las facturas emitidas no actúa con la clave de servidor: aquí solo entran borradores.
    if (tabla === 'facturas' && (fila.estado !== 'borrador' || CAMPOS_FACTURA_EMITIDA.some((c) => fila[c] !== null && fila[c] !== undefined))) throw new Error('Desde el conector solo se crean facturas en borrador.');
  }

  async insertar(tabla: string, fila: Fila, select?: string): Promise<Fila> {
    await this.#validar(tabla, fila, 'create');
    const r = regla(tabla);
    const completa = { ...fila, ...(r.columnaLinea ? { [r.columnaLinea]: LINEA } : {}), ...(tabla === 'presupuestos' || tabla === 'saldos_caja' ? { created_by: this.#uid } : {}) };
    const q = this.#db.from(tabla).insert(completa);
    const { data, error } = select ? await q.select(select).single() : await q;
    if (error) throw new Error(`No se pudo guardar (${tabla}): ${error.message}`);
    return (data ?? {}) as unknown as Fila;
  }

  async actualizar(tabla: string, id: string, cambio: Fila): Promise<void> {
    await this.#validar(tabla, cambio, 'edit');
    if (!(await this.#ids(tabla)).has(id)) throw new Error('Registro no encontrado en La Montada o sin permiso.');
    const r = regla(tabla);
    if ('id' in cambio && cambio.id !== id) throw new Error('No se puede cambiar el id de un registro.');
    let q = this.#db.from(tabla).update(cambio).eq('id', id);
    if (r.columnaLinea) q = q.eq(r.columnaLinea, LINEA);
    const { data, error } = await q.select('id');
    if (error) throw new Error(`No se pudo guardar (${tabla}): ${error.message}`);
    if (!data?.length) throw new Error('No se ha guardado: el registro ya no existe o no es de La Montada.');
  }

  /** Igual que la función crear_carpeta_sound de la app, que necesita una sesión de usuario. */
  async crearCliente(nombre: string): Promise<string> {
    const limpio = nombre.trim();
    if (!permisoSeccion(this.permisos, 'clientes', 'create')) throw new Error('Tu usuario no tiene permiso para crear clientes.');
    if (limpio.length < 1 || limpio.length > 200) throw new Error('Indica el nombre (máximo 200 letras).');
    const id = crypto.randomUUID();
    const a = await this.#db.from('clientes').insert({ id, nombre: limpio });
    if (a.error) throw new Error(a.error.message);
    const b = await this.#db.from('crm_sound_clientes').insert({ cliente_id: id, carpeta_cliente: true });
    if (b.error) { await this.#db.from('clientes').delete().eq('id', id); throw new Error(b.error.message); } // deshace solo lo que acaba de crear
    return id;
  }

  /** Documentos de un evento, gasto o factura: hace falta ver el registro y tener su sección. */
  async documentos(tipo: string, id: string): Promise<Fila[]> {
    const d = ({ ingreso: ['ingresos', 'ingresos'], gasto: ['gastos', 'gastos'], factura: ['facturas', 'facturas'] } as Record<string, [string, string]>)[tipo];
    if (!d || !permisoSeccion(this.permisos, d[1], 'view') || !(await this.#ids(d[0])).has(id)) return [];
    return this.#todo('documentos', 'id,nombre,tipo,fecha_subida,subido_por_nombre,entity_type,entity_id', { entity_type: tipo, entity_id: id });
  }

  // ── Historial, idempotencia y avisos: siempre con el usuario del token ──────
  async historial(f: { entidad?: string; id?: string; desde?: string }): Promise<Fila[]> {
    if (!permisoLinea(this.permisos, 'view')) return [];
    let q = this.#db.from('mcp_auditoria').select('*').order('created_at', { ascending: false }).limit(1000);
    if (f.entidad) q = q.eq('entidad', f.entidad);
    if (f.id) q = q.eq('entidad_id', f.id);
    if (f.desde) q = q.gte('created_at', f.desde);
    const { data, error } = await q; if (error) throw new Error(error.message);
    return (data ?? []) as Fila[];
  }
  async apuntarHistorial(x: { herramienta: string; entidad: string; entidad_id: string | null; antes: unknown; despues: unknown }): Promise<boolean> {
    const { error } = await this.#db.from('mcp_auditoria').insert({ ...x, user_id: this.#uid, via: 'Claude' });
    if (error) console.error('conector: historial', error.message);
    return !error;
  }
  async repetida(clave: string): Promise<{ resultado: unknown } | null> {
    const { data, error } = await this.#db.from('mcp_idempotencia').select('resultado').eq('user_id', this.#uid).eq('clave', clave).maybeSingle();
    if (error) throw new Error(`No se pudo comprobar si la operación estaba repetida: ${error.message}`);
    return data;
  }
  async recordar(clave: string, herramienta: string, resultado: unknown) { await this.#db.from('mcp_idempotencia').insert({ user_id: this.#uid, clave, herramienta, resultado }); }
  async descartados(): Promise<Set<string>> { return new Set((await this.#todo('avisos_descartados', 'aviso_id', { user_id: this.#uid })).map((r) => String(r.aviso_id))); }
  async descartar(avisoId: string) {
    const { error } = await this.#db.from('avisos_descartados').upsert({ user_id: this.#uid, aviso_id: avisoId }); if (error) throw new Error(error.message);
  }
}
