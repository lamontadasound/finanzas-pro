// Carga de datos de La Montada con la sesión del usuario (pasa por sus permisos)
// y utilidades comunes de las herramientas.
import type { SupabaseClient } from '@supabase/supabase-js';
import { mapIngreso, mapGasto, mapGastoEvento, mapFactura, mapSocio, mapMovimientoSocio, mapEquipo } from '../../src/lib/dbMap';
import { lineaDeIngreso, lineaDeGasto, lineaDeFactura } from '../../src/lib/contabilidad';
import { mapCuenta, mapSaldo, type CuentaCaja, type SaldoCaja, type RawCuenta, type RawSaldo } from '../../src/lib/caja';
import { mapAsignacion, mapPorcentaje, type AsignacionReparto, type PorcentajeSublinea, type RawAsignacion, type RawPorcentaje } from '../../src/lib/repartoTrimestre';
import type { Ingreso, Gasto, GastoEvento, Factura, Socio, MovimientoSocio, Equipo } from '../../src/types';

export interface Usuario { id: string; nombre: string; email: string }
export interface Contexto { db: SupabaseClient; usuario: Usuario; hoy: string }

export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100 || 0;
export const hoyISO = () => new Date().toISOString().slice(0, 10);

async function todo<T = Record<string, unknown>>(db: SupabaseClient, tabla: string, select = '*', mod?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    let q = db.from(tabla).select(select).range(desde, desde + 999);
    if (mod) q = mod(q);
    const { data, error } = await q;
    if (error) throw new Error(`${tabla}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

/** Datos de la línea La Montada, cargados una sola vez por llamada. */
export class Datos {
  private cache = new Map<string, Promise<unknown>>();
  constructor(private db: SupabaseClient) {}
  private una<T>(k: string, f: () => Promise<T>): Promise<T> { if (!this.cache.has(k)) this.cache.set(k, f()); return this.cache.get(k) as Promise<T>; }
  ingresosTodos = () => this.una('ingresosTodos', async () => (await todo(this.db, 'ingresos')).map((r) => mapIngreso(r as never)));
  ingresos = () => this.una('ingresos', async () => (await this.ingresosTodos()).filter((i: Ingreso) => lineaDeIngreso(i) === 'montada_sound'));
  gastos = () => this.una('gastos', async () => (await todo(this.db, 'gastos')).map((r) => mapGasto(r as never)).filter((g: Gasto) => lineaDeGasto(g) === 'montada_sound'));
  gastosEvento = () => this.una('gastosEvento', async () => { const ids = new Set((await this.ingresos()).map((i) => i.id)); return (await todo(this.db, 'gastos_evento')).map((r) => mapGastoEvento(r as never)).filter((g: GastoEvento) => ids.has(g.ingresoId)); });
  facturas = () => this.una('facturas', async () => (await todo(this.db, 'facturas')).map((r) => mapFactura(r as never)).filter((f: Factura) => lineaDeFactura(f) === 'montada_sound'));
  socios = () => this.una('socios', async () => (await todo(this.db, 'socios')).map((r) => mapSocio(r as never)).filter((s: Socio) => (s.lineaNegocio ?? 'montada_sound') === 'montada_sound'));
  movimientos = () => this.una('movimientos', async () => { const ids = new Set((await this.socios()).map((s) => s.id)); return (await todo(this.db, 'movimientos_socios')).map((r) => mapMovimientoSocio(r as never)).filter((m: MovimientoSocio) => ids.has(m.socioId)); });
  cuentas = () => this.una('cuentas', async () => (await todo<RawCuenta>(this.db, 'cuentas_caja', '*', (q) => q.eq('linea', 'montada_sound'))).map(mapCuenta) as CuentaCaja[]);
  saldos = () => this.una('saldos', async () => (await todo<RawSaldo>(this.db, 'saldos_caja')).map(mapSaldo) as SaldoCaja[]);
  porcentajes = () => this.una('porcentajes', async () => (await todo<RawPorcentaje>(this.db, 'reparto_sublineas', 'sublinea,socio_id,porcentaje,desde')).map(mapPorcentaje) as PorcentajeSublinea[]);
  asignaciones = () => this.una('asignaciones', async () => (await todo<RawAsignacion>(this.db, 'reparto_asignaciones', 'movimiento_id,anio,trimestre,sublinea,importe')).map(mapAsignacion) as AsignacionReparto[]);
  colchon = () => this.una('colchon', async () => { const { data } = await this.db.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', 'colchon_caja').maybeSingle(); return Number(data?.valor ?? 5000) || 5000; });
  enlaces = () => this.una('enlaces', async () => todo<{ factura_id: string; ingreso_id: string }>(this.db, 'factura_eventos', 'factura_id,ingreso_id'));
  equipo = () => this.una('equipo', async () => (await todo(this.db, 'equipo')).map((r) => mapEquipo(r as never)).filter((e: Equipo) => e.area === 'montada'));
  leads = () => this.una('leads', async () => todo<Record<string, unknown>>(this.db, 'sound_leads', '*', (q) => q.eq('eliminado', false)));
  presupuestos = () => this.una('presupuestos', async () => todo<Record<string, unknown>>(this.db, 'presupuestos', 'id,numero,linea_negocio,contenido,revision', (q) => q.eq('linea_negocio', 'montada_sound')));
  contratos = () => this.una('contratos', async () => todo<Record<string, unknown>>(this.db, 'sound_contracts'));
  clientes = () => this.una('clientes', async () => todo<Record<string, unknown>>(this.db, 'crm_sound_clientes', '*,cliente:clientes(*)', (q) => q.is('eliminado_en', null).eq('carpeta_cliente', true)));
  descartados = (uid: string) => this.una('descartados', async () => new Set((await todo<{ aviso_id: string }>(this.db, 'avisos_descartados', 'aviso_id', (q) => q.eq('user_id', uid))).map((r) => r.aviso_id)));
  /** Facturas emitidas (no borradores ni anuladas) de un evento: enlace directo o tabla factura_eventos. */
  async facturasDe(ingresoId: string, soloFiscales = true): Promise<Factura[]> {
    const [fs, en] = await Promise.all([this.facturas(), this.enlaces()]);
    const ids = new Set(en.filter((e) => e.ingreso_id === ingresoId).map((e) => e.factura_id));
    return fs.filter((f) => (f.ingresoId === ingresoId || ids.has(f.id)) && (!soloFiscales || (f.tipo === 'emitida' && f.estado !== 'borrador' && f.estado !== 'anulada')));
  }
}

// ── Respuestas ───────────────────────────────────────────────────────────────
export type Respuesta = { content: { type: 'text'; text: string }[]; isError?: boolean };
export const ok = (datos: unknown): Respuesta => ({ content: [{ type: 'text', text: JSON.stringify(datos, null, 1) }] });
export const fallo = (mensaje: string): Respuesta => ({ content: [{ type: 'text', text: JSON.stringify({ error: mensaje }) }], isError: true });
export const noDisponible = (motivo: string): Respuesta => ok({ disponible: false, aviso: `No disponible: ${motivo}` });

/** Paginación por cursor (posición codificada). */
export function paginar<T>(xs: T[], limit = 50, cursor?: string) {
  const lim = Math.min(Math.max(1, Math.floor(limit) || 50), 200);
  const desde = cursor ? Math.max(0, Number(Buffer.from(cursor, 'base64url').toString()) || 0) : 0;
  const items = xs.slice(desde, desde + lim);
  const sig = desde + lim < xs.length ? Buffer.from(String(desde + lim)).toString('base64url') : null;
  return { total: xs.length, items, next_cursor: sig };
}
export const enRango = (fecha: string | undefined, desde?: string, hasta?: string) => !!fecha && (!desde || fecha.slice(0, 10) >= desde) && (!hasta || fecha.slice(0, 10) <= hasta);
const norm = (s?: string) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const contiene = (texto: string | undefined, q?: string) => !q || norm(texto).includes(norm(q).trim());

/** Importe con desglose: base, IVA y total. */
export const importe = (base: number, iva: number, total?: number) => ({ base: r2(base), iva: r2(iva), total: r2(total ?? base + iva) });

// ── Escrituras: modo prueba, idempotencia e historial ────────────────────────
export interface OpcionesEscritura { dry_run?: boolean; idempotency_key?: string }
export async function escribir<T>(ctx: Contexto, herramienta: string, o: OpcionesEscritura, plan: { entidad: string; entidadId?: string; antes?: unknown; despues: unknown }, aplicar: () => Promise<T>): Promise<Respuesta> {
  if (o.dry_run) return ok({ dry_run: true, haria: { herramienta, entidad: plan.entidad, id: plan.entidadId ?? null, antes: plan.antes ?? null, despues: plan.despues }, aviso: 'No se ha guardado nada.' });
  const clave = o.idempotency_key?.trim();
  if (clave) {
    const { data } = await ctx.db.from('mcp_idempotencia').select('resultado').eq('user_id', ctx.usuario.id).eq('clave', clave).maybeSingle();
    if (data) return ok({ repetido: true, aviso: 'Esta clave de idempotencia ya se usó: no se ha vuelto a guardar.', resultado: data.resultado });
  }
  const resultado = await aplicar();
  await ctx.db.from('mcp_auditoria').insert({ user_id: ctx.usuario.id, via: 'Claude', herramienta, entidad: plan.entidad, entidad_id: plan.entidadId ?? (resultado as { id?: string })?.id ?? null, antes: plan.antes ?? null, despues: plan.despues });
  if (clave) await ctx.db.from('mcp_idempotencia').insert({ user_id: ctx.usuario.id, clave, herramienta, resultado: resultado as never });
  return ok(resultado);
}
