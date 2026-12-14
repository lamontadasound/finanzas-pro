import { useAuthStore } from '../store/useAuthStore';
import { NO_PERMS } from '../types';
import { supabase } from './supabase';
import {
  check,
  mapCliente,
  mapConfiguracionFiscal,
  mapDocumento,
  mapEquipo,
  mapEvento,
  mapFactura,
  mapGasto,
  mapGastoEvento,
  mapImpuesto,
  mapIngreso,
  mapMovimientoSocio,
  mapPagoEvento,
  mapProyectoEmisor,
  mapSocio,
  mapSuplido,
  mapUsuario,
  toDbCliente,
  toDbConfiguracionFiscal,
  toDbDocumento,
  toDbEquipo,
  toDbEvento,
  toDbFactura,
  toDbGasto,
  toDbGastoEvento,
  toDbImpuesto,
  toDbIngreso,
  toDbMovimientoSocio,
  toDbPagoEvento,
  toDbProyectoEmisor,
  toDbSocio,
  toDbSuplido,
  toDbUsuario,
} from './dbMap';
export { mapFactura, toDbDocumento, toDbFactura } from './dbMap';
import type {
  RawCliente,
  RawConfiguracionFiscal,
  RawDocumento,
  RawEquipo,
  RawEvento,
  RawFactura,
  RawGasto,
  RawGastoEvento,
  RawImpuesto,
  RawIngreso,
  RawMovimientoSocio,
  RawPagoEvento,
  RawProyectoEmisor,
  RawSocio,
  RawSuplido,
  RawUsuario,
} from './dbMap';
import type {
  Evento, Ingreso, Gasto, Suplido, Factura, Equipo,
  GastoEvento, PagoEvento, Documento, Usuario, Socio, MovimientoSocio, Impuesto,
  PermisosLineas, PermisosModulos, Permisos, Cliente, ConfiguracionFiscal, PermisosFacturacion,
} from '../types';
function makeCrud<T, R>(
  table: string,
  mapFrom: (r: R) => T,
  mapTo: (t: T) => R,
  orderCol: string,
  /** Columnas explícitas para `select()` — por defecto `'*'`. Se usa para
   *  `usuarios`, donde el frontend NUNCA debe descargar `password_hash`
   *  (Fase G: ni conocerlo ni compararlo — Supabase Auth es la única fuente
   *  de verificación de credenciales). */
  selectCols: string = '*',
) {
  return {
    async getById(id: string): Promise<T> {
      const { data, error } = await supabase.from(table).select(selectCols).eq('id', id).single();
      check(error, `${table}.getById`);
      return mapFrom(data as R);
    },
    async getAll(): Promise<T[]> {
      const auth=useAuthStore.getState();
      if (!auth.profile?.activo) return [];
      const lineTables=['ingresos','gastos','facturas','equipo','impuestos','documentos','gastos_evento','pagos_evento','suplidos'];
      const rows: T[]=[];
      for(let offset=0;;offset+=500) {
        let query=supabase.from(table).select(selectCols).order(orderCol,{ascending:false}).order('id').range(offset,offset+499);
        if (!auth.isAdmin() && lineTables.includes(table)) {
          const lines=auth.lineasVisibles(); if(!lines.length) return [];
          query=query.in('linea_negocio',lines);
        }
        if(!auth.isAdmin() && ['eventos','socios','movimientos_socios'].includes(table) && !auth.canViewLinea('montada_sound')) return [];
        const {data,error}=await query;
        check(error,`${table}.getAll`);
        rows.push(...((data??[]) as R[]).map(mapFrom));
        if(!data || data.length<500) break;
      }
      return rows;
    },
    async insert(item: T): Promise<void> {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await supabase.from(table).insert(mapTo(item) as any);
      check(error, `${table}.insert`);
    },
    async upsert(item: T): Promise<void> {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await supabase.from(table).upsert(mapTo(item) as any, { onConflict: 'id' });
      check(error, `${table}.upsert`);
    },
    // ── Insertar SOLO si no existe — nunca sobrescribe una fila existente ──
    // Distinto de `upsert`: `upsert` SIEMPRE pisa la fila con los campos que
    // le pases, aunque el servidor ya tenga datos más recientes/reales (el
    // caso exacto que rompía la emisión de facturas en un reintento: el
    // borrador local, sin número, pisaba una factura YA emitida). Con
    // `ignoreDuplicates: true`, si la fila ya existe, Postgres simplemente
    // no hace nada — cero riesgo de borrar `numero_secuencial`, `estado` o
    // los snapshots fiscales de una factura que el servidor ya emitió.
    async insertIfMissing(item: T): Promise<void> {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await supabase.from(table).upsert(mapTo(item) as any, { onConflict: 'id', ignoreDuplicates: true });
      check(error, `${table}.insertIfMissing`);
    },
    async delete(id: string): Promise<void> {
      const { error } = await supabase.from(table).delete().eq('id', id).select('id').single();
      check(error, `${table}.delete`);
    },
  };
}

// ── API pública ───────────────────────────────────────────────────────────────

export const db = {
  profiles: {
    async getAll(): Promise<Usuario[]> {
      const results=await Promise.all([
        supabase.from('profiles').select('id,email,nombre,rol,activo,created_at'),
        supabase.from('user_line_permissions').select('*'),
        supabase.from('user_module_permissions').select('*'),
      ]);
      for(const result of results) check(result.error,'profiles.getAll');
      const [profiles,lines,modules]=results.map(x=>x.data??[]);
      const perm=(r: Record<string,unknown>)=>({ver:!!r.can_view,crear:!!r.can_create,editar:!!r.can_edit,eliminar:!!r.can_delete});
      return profiles.map(p=>({id:p.id,email:p.email,nombre:p.nombre,rol:p.rol,activo:p.activo,createdAt:p.created_at,permisos:NO_PERMS,
        permisosLineas:Object.fromEntries(lines.filter(x=>x.user_id===p.id).map(x=>[x.linea_negocio,{...perm(x),secciones:x.secciones}])),
        permisosModulos:Object.fromEntries(modules.filter(x=>x.user_id===p.id).map(x=>[x.modulo,perm(x)])),
      } as Usuario));
    },
  },
  eventos:      makeCrud<Evento,      RawEvento>      ('eventos',      mapEvento,      toDbEvento,      'fecha'),
  ingresos:     makeCrud<Ingreso,     RawIngreso>     ('ingresos',     mapIngreso,     toDbIngreso,     'fecha_evento'),
  gastos:       makeCrud<Gasto,       RawGasto>       ('gastos',       mapGasto,       toDbGasto,       'fecha'),
  suplidos:     makeCrud<Suplido,     RawSuplido>     ('suplidos',     mapSuplido,     toDbSuplido,     'fecha'),
  facturas: {
    ...makeCrud<Factura, RawFactura>('facturas', mapFactura, toDbFactura, 'fecha'),
    async updatePayment(id: string, patch: Partial<Factura>) {
      const update: Record<string, unknown> = {};
      for (const [client, column] of Object.entries({ pagada: 'pagada', pagosRecibidos: 'pagos_recibidos', fechaPago: 'fecha_pago', enviada: 'enviada' })) {
        if (client in patch) update[column] = patch[client as keyof Factura];
      }
      const { data, error } = await supabase.from('facturas').update(update).eq('id', id).select().single();
      if (error) throw error;
      return mapFactura(data as RawFactura);
    },
  },
  equipo:       makeCrud<Equipo,      RawEquipo>      ('equipo',       mapEquipo,      toDbEquipo,      'fecha_compra'),
  gastosEvento: makeCrud<GastoEvento, RawGastoEvento> ('gastos_evento', mapGastoEvento, toDbGastoEvento, 'fecha'),
  pagosEvento:  makeCrud<PagoEvento,  RawPagoEvento>  ('pagos_evento',  mapPagoEvento,  toDbPagoEvento,  'fecha'),
  documentos:   makeCrud<Documento,   RawDocumento>   ('documentos',   mapDocumento,   toDbDocumento,   'fecha_subida'),
  // Fase G: `password_hash` explícitamente excluido del select — el
  // frontend no debe descargarlo bajo ningún concepto.
  usuarios:     makeCrud<Usuario,     RawUsuario>     ('usuarios',     mapUsuario,     toDbUsuario,     'created_at', 'id, email, nombre, rol, activo, permisos, created_at'),
  socios:            makeCrud<Socio,            RawSocio>            ('socios',             mapSocio,            toDbSocio,            'created_at'),
  movimientosSocios: makeCrud<MovimientoSocio,  RawMovimientoSocio>  ('movimientos_socios', mapMovimientoSocio,  toDbMovimientoSocio, 'fecha'),
  impuestos:         makeCrud<Impuesto,         RawImpuesto>         ('impuestos',          mapImpuesto,         toDbImpuesto,        'fecha'),
  clientes:          makeCrud<Cliente,          RawCliente>          ('clientes',           mapCliente,          toDbCliente,         'created_at'),

  // ── Emisores fiscales (Fase H) — lista, ya no una fila única ────────────
  // Sustituye por completo el antiguo `configuracionFiscal.get/upsert` de
  // fila fija — ver `AppState.emisores`/`proyectoEmisorMap`.
  emisores: makeCrud<ConfiguracionFiscal, RawConfiguracionFiscal>('configuracion_fiscal', mapConfiguracionFiscal, toDbConfiguracionFiscal, 'id'),

  // `proyecto_emisor` — clave primaria `linea_id`, no encaja en el CRUD
  // genérico por id-uuid; se expone como getAll/set dedicados.
  proyectoEmisor: {
    async getAll(): Promise<{ lineaId: string; emisorId: string }[]> {
      const { data, error } = await supabase.from('proyecto_emisor').select('*');
      check(error, 'proyectoEmisor.getAll');
      return ((data ?? []) as RawProyectoEmisor[]).map(mapProyectoEmisor);
    },
    async set(lineaId: string, emisorId: string): Promise<void> {
      const { error } = await supabase.from('proyecto_emisor')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .upsert(toDbProyectoEmisor({ lineaId, emisorId }) as any, { onConflict: 'linea_id' });
      check(error, 'proyectoEmisor.set');
    },
  },

  // ── Permisos finos de facturación (Fase H) — gestionados desde Usuarios ──
  permisosFacturacion: {
    async getAll(): Promise<Record<string, PermisosFacturacion>> {
      const { data, error } = await supabase.from('user_facturacion_permissions').select('user_id, puede_emitir, puede_rectificar, puede_gestionar_numeracion');
      check(error, 'permisosFacturacion.getAll');
      const out: Record<string, PermisosFacturacion> = {};
      for (const r of (data ?? []) as { user_id: string; puede_emitir: boolean; puede_rectificar: boolean; puede_gestionar_numeracion: boolean }[]) {
        out[r.user_id] = { emitir: r.puede_emitir, rectificar: r.puede_rectificar, gestionarNumeracion: r.puede_gestionar_numeracion };
      }
      return out;
    },
    async set(userId: string, p: PermisosFacturacion): Promise<void> {
      const { error } = await supabase.from('user_facturacion_permissions').upsert(
        { user_id: userId, puede_emitir: p.emitir, puede_rectificar: p.rectificar, puede_gestionar_numeracion: p.gestionarNumeracion },
        { onConflict: 'user_id' },
      );
      check(error, 'permisosFacturacion.set');
    },
  },
};
