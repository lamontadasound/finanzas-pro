import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Acceso, REGLAS, cargarPermisos, puedeEscribir, puedeVer, type Permisos } from './acceso';
import { esClaveSecreta } from './entorno';

const T = { can_view: true, can_create: true, can_edit: true }, F = { can_view: false, can_create: false, can_edit: false };
const permisos = (p: Partial<Permisos>): Permisos => ({ userId: 'u1', activo: true, admin: false, linea: null, contabilidad: null, ...p });
const socio = permisos({ linea: { ...T, secciones: null } });
const comercial = permisos({ userId: 'u2', linea: { ...T, secciones: ['crm', 'presupuestos', 'contratos', 'clientes', 'inversiones', 'calendario'] } });
const otraLinea = permisos({ userId: 'u3', linea: { ...F, secciones: null } });
const admin = permisos({ userId: 'u5', admin: true });

/** Base de datos de mentira SIN RLS, como la ve la clave secreta. */
function falsa(tablas: Record<string, Record<string, unknown>[]>) {
  const escrituras: { tabla: string; op: string; fila: unknown }[] = [];
  const from = (tabla: string) => {
    let filas = [...(tablas[tabla] ?? [])], uno = false, cambio: Record<string, unknown> | null = null;
    const q: any = {
      select: () => q, order: () => q, limit: () => q, range: (a: number, b: number) => { filas = filas.slice(a, b + 1); return q; },
      eq: (k: string, v: unknown) => { filas = filas.filter((f) => f[k] === v); return q; }, is: (k: string) => { filas = filas.filter((f) => f[k] == null); return q; }, gte: () => q,
      maybeSingle: () => { uno = true; return q; }, single: () => { uno = true; return q; },
      insert: (fila: Record<string, unknown>) => { escrituras.push({ tabla, op: 'insert', fila }); filas = [fila]; return q; },
      upsert: (fila: unknown) => { escrituras.push({ tabla, op: 'upsert', fila }); return q; },
      update: (fila: Record<string, unknown>) => { cambio = fila; return q; },
      then: (ok: (x: unknown) => unknown) => { if (cambio) for (const f of filas) escrituras.push({ tabla, op: 'update', fila: { id: f.id, ...cambio } }); return Promise.resolve({ data: uno ? filas[0] ?? null : filas, error: null }).then(ok); },
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, escrituras };
}
const M = 'montada_sound';
const datos = () => ({
  ingresos: [{ id: 'i1', linea_negocio: M }, { id: 'iDJ', linea_negocio: 'dj' }, { id: 'iRM', linea_negocio: 'real_madrid' }, { id: 'iINS', linea_negocio: 'montada_installations' }],
  gastos: [{ id: 'g1', linea_negocio: M }, { id: 'gRM', linea_negocio: 'real_madrid' }],
  gastos_evento: [{ id: 'e1', linea_negocio: M, ingreso_id: 'i1' }, { id: 'eDJ', linea_negocio: 'dj', ingreso_id: 'iDJ' }, { id: 'eRaro', linea_negocio: M, ingreso_id: 'iDJ' }],
  facturas: [{ id: 'f1', linea_negocio: M, ingreso_id: null }, { id: 'f2', linea_negocio: M, ingreso_id: 'iDJ' }, { id: 'fDJ', linea_negocio: 'dj', ingreso_id: null }],
  socios: [{ id: 's1', linea_negocio: M }, { id: 'sINS', linea_negocio: 'montada_installations' }],
  movimientos_socios: [{ id: 'm1', socio_id: 's1' }, { id: 'mINS', socio_id: 'sINS' }],
  reparto_asignaciones: [{ movimiento_id: 'm1' }, { movimiento_id: 'mINS' }],
  equipo: [{ id: 'q1', linea_negocio: M }, { id: 'qRM', linea_negocio: 'real_madrid' }],
  documentos: [{ entity_type: 'ingreso', entity_id: 'i1', nombre: 'a' }, { entity_type: 'ingreso', entity_id: 'iDJ', nombre: 'b' }],
  sound_leads: [{ id: 'l1' }], sound_contracts: [{ id: 'k1' }], presupuestos: [{ id: 'p1', linea_negocio: M }, { id: 'pINS', linea_negocio: 'montada_installations' }],
  mcp_idempotencia: [{ user_id: 'otro', clave: 'k', resultado: 'ajeno' }], avisos_descartados: [{ user_id: 'otro', aviso_id: 'x' }, { user_id: 'u1', aviso_id: 'y' }],
});
const ids = (xs: Record<string, unknown>[]) => xs.map((x) => x.id);

describe('permisos del conector (los mismos que el RLS)', () => {
  it('solo salen filas de La Montada, también para el administrador', async () => {
    for (const p of [socio, admin]) {
      const a = new Acceso(falsa(datos()).db, p);
      expect(ids(await a.leer('ingresos'))).toEqual(['i1']);
      expect(ids(await a.leer('gastos'))).toEqual(['g1']);
      expect(ids(await a.leer('gastos_evento'))).toEqual(['e1']);
      expect(ids(await a.leer('socios'))).toEqual(['s1']);
      expect(ids(await a.leer('movimientos_socios'))).toEqual(['m1']);
      expect(await a.leer('reparto_asignaciones')).toEqual([{ movimiento_id: 'm1' }]);
      expect(ids(await a.leer('equipo'))).toEqual(['q1']);
      expect(ids(await a.leer('presupuestos'))).toEqual(['p1']);
    }
    expect(ids(await new Acceso(falsa(datos()).db, socio).leer('facturas'))).toEqual(['f1']);
    expect(ids(await new Acceso(falsa(datos()).db, admin).leer('facturas'))).toEqual(['f1', 'f2']);
  });
  it('quien solo tiene secciones comerciales no ve dinero', async () => {
    const a = new Acceso(falsa(datos()).db, comercial);
    for (const t of ['ingresos', 'gastos', 'gastos_evento', 'facturas', 'socios', 'movimientos_socios', 'reparto_asignaciones']) expect(await a.leer(t), t).toEqual([]);
    expect(ids(await a.leer('sound_leads'))).toEqual(['l1']);
    expect(ids(await a.leer('equipo'))).toEqual(['q1']);
    expect(await a.documentos('ingreso', 'i1')).toEqual([]);
    await expect(a.insertar('gastos', { id: 'n', area: 'montada' })).rejects.toThrow(/permiso/);
    await expect(a.actualizar('ingresos', 'i1', { notas: 'x' })).rejects.toThrow(/permiso/);
  });
  it('sin acceso a la línea, o con el usuario desactivado, no ve nada', () => {
    for (const p of [otraLinea, permisos({}), { ...socio, activo: false }, { ...admin, activo: false }])
      for (const t of Object.keys(REGLAS)) { expect(puedeVer(p, t), t).toBe(false); expect(puedeEscribir(p, t, 'create')).toBe(false); expect(puedeEscribir(p, t, 'edit')).toBe(false); }
  });
  it('contabilidad permite ver facturas, pero no salta la línea', () => {
    const p = permisos({ contabilidad: T, linea: { ...T, secciones: ['crm'] } });
    expect(puedeVer(p, 'facturas')).toBe(true);
    expect(puedeVer(p, 'ingresos')).toBe(false);
    expect(puedeVer(permisos({ contabilidad: T }), 'facturas')).toBe(false);
  });
  it('una tabla fuera de la lista no existe para el conector', async () => {
    const a = new Acceso(falsa(datos()).db, admin);
    for (const t of ['profiles', 'mcp_tokens', 'impuestos', 'toString', '__proto__']) { await expect(a.leer(t)).rejects.toThrow(/no permitida/); await expect(a.insertar(t, {})).rejects.toThrow(/no permitida/); }
  });
  it('los permisos se leen del usuario del token', async () => {
    const { db } = falsa({ profiles: [{ id: 'u1', rol: 'usuario', activo: true }], user_line_permissions: [{ user_id: 'otro', linea_negocio: M, ...T, secciones: null }, { user_id: 'u1', linea_negocio: 'dj', ...T, secciones: null }] });
    const p = await cargarPermisos(db, 'u1');
    expect(p.linea).toBeNull(); expect(puedeVer(p, 'ingresos')).toBe(false);
    expect((await cargarPermisos(db, 'no-existe')).activo).toBe(false);
  });
});

describe('escrituras del conector', () => {
  it('no toca registros de otras líneas aunque se sepa su id', async () => {
    const { db, escrituras } = falsa(datos()); const a = new Acceso(db, admin);
    await expect(a.actualizar('ingresos', 'iDJ', { notas: 'x' })).rejects.toThrow(/no encontrado/);
    await expect(a.actualizar('gastos', 'gRM', { socio_id: null })).rejects.toThrow(/no encontrado/);
    await expect(a.actualizar('ingresos', 'i1', { linea_negocio: 'dj' })).rejects.toThrow(/solo escribe/);
    await expect(a.actualizar('ingresos', 'i1', { id: 'iDJ' })).rejects.toThrow(/id/);
    await expect(a.insertar('gastos', { id: 'n', area: 'dj' })).rejects.toThrow(/solo escribe/);
    await expect(a.insertar('gastos_evento', { id: 'n', area: 'montada', ingreso_id: 'iDJ' })).rejects.toThrow(/se vincula/);
    await expect(a.insertar('movimientos_socios', { id: 'n', socio_id: 'sINS' })).rejects.toThrow(/se vincula/);
    await expect(a.insertar('factura_eventos', { factura_id: 'fDJ', ingreso_id: 'i1' })).rejects.toThrow(/se vincula/);
    expect(escrituras).toEqual([]);
    await a.actualizar('ingresos', 'i1', { notas: 'ok' });
    expect(escrituras).toEqual([{ tabla: 'ingresos', op: 'update', fila: { id: 'i1', notas: 'ok' } }]);
  });
  it('las facturas solo entran en borrador y nunca se cambian', async () => {
    const { db, escrituras } = falsa(datos()); const a = new Acceso(db, admin);
    await expect(a.insertar('facturas', { id: 'n', area: 'montada', estado: 'emitida' })).rejects.toThrow(/borrador/);
    await expect(a.insertar('facturas', { id: 'n', area: 'montada', estado: 'borrador', numero_secuencial: 9 })).rejects.toThrow(/borrador/);
    await expect(a.actualizar('facturas', 'f1', { total: 1 })).rejects.toThrow(/permiso/);
    expect(escrituras).toEqual([]);
    await a.insertar('facturas', { id: 'n', area: 'montada', estado: 'borrador' });
    expect(escrituras[0].fila).toMatchObject({ estado: 'borrador', linea_negocio: M });
  });
  it('el historial, la repetición y los avisos van con el usuario real del token', async () => {
    const { db, escrituras } = falsa(datos()); const a = new Acceso(db, socio);
    await a.apuntarHistorial({ herramienta: 'h', entidad: 'evento', entidad_id: 'i1', antes: null, despues: {} });
    expect(escrituras[0].fila).toMatchObject({ user_id: 'u1', via: 'Claude' });
    expect(await a.repetida('k')).toBeNull();
    expect([...await a.descartados()]).toEqual(['y']);
    await a.insertar('presupuestos', { contenido: {}, created_by: 'otro' });
    expect(escrituras[1].fila).toMatchObject({ created_by: 'u1', linea_negocio: M });
  });
});

it('distingue la clave secreta de la pública', () => {
  const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`;
  expect(['sb_secret_abc', jwt('service_role'), 'sb_publishable_abc', jwt('anon'), '', 'loquesea'].map(esClaveSecreta)).toEqual([true, true, false, false, false, false]);
});
