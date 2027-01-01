// Carga de datos de La Montada con los permisos del usuario (ver acceso.ts)
// y utilidades comunes de las herramientas.
import type { Lead } from '../../src/lib/soundLeads';
import type { Acceso } from './acceso';
import { mapIngreso, mapGasto, mapGastoEvento, mapFactura, mapSocio, mapMovimientoSocio, mapEquipo } from '../../src/lib/dbMap';
import { lineaDeIngreso, lineaDeGasto, lineaDeFactura } from '../../src/lib/contabilidad';
import { movimientosMontada } from '../../src/lib/movimientos';
import { CLAVE_CAJA_DESDE, cajaCalculada, leerFecha, mapCuenta, mapSaldo, type CuentaCaja, type SaldoCaja, type RawCuenta, type RawSaldo } from '../../src/lib/caja';
import { CLAVE_DEUDA, leerDeuda, mapAsignacion, mapPorcentaje, type AsignacionReparto, type PorcentajeSublinea, type RawAsignacion, type RawPorcentaje } from '../../src/lib/repartoTrimestre';
import type { Ingreso, Gasto, GastoEvento, Factura, Socio, MovimientoSocio, Equipo } from '../../src/types';

export interface Usuario { id: string; nombre: string; email: string }
export interface Contexto { acceso: Acceso; usuario: Usuario; hoy: string }

export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100 || 0;
export const hoyISO = () => new Date().toISOString().slice(0, 10);

/** Datos de la línea La Montada, cargados una sola vez por llamada. */
export class Datos {
  private cache = new Map<string, Promise<unknown>>();
  constructor(private acceso: Acceso) {}
  private una<T>(k: string, f: () => Promise<T>): Promise<T> { if (!this.cache.has(k)) this.cache.set(k, f()); return this.cache.get(k) as Promise<T>; }
  ingresos = () => this.una('ingresos', async () => (await this.acceso.leer('ingresos')).map((r) => mapIngreso(r as never)).filter((i: Ingreso) => lineaDeIngreso(i) === 'montada_sound'));
  gastos = () => this.una('gastos', async () => (await this.acceso.leer('gastos')).map((r) => mapGasto(r as never)).filter((g: Gasto) => lineaDeGasto(g) === 'montada_sound'));
  gastosEvento = () => this.una('gastosEvento', async () => { const ids = new Set((await this.ingresos()).map((i) => i.id)); return (await this.acceso.leer('gastos_evento')).map((r) => mapGastoEvento(r as never)).filter((g: GastoEvento) => ids.has(g.ingresoId)); });
  facturas = () => this.una('facturas', async () => (await this.acceso.leer('facturas')).map((r) => mapFactura(r as never)).filter((f: Factura) => lineaDeFactura(f) === 'montada_sound'));
  socios = () => this.una('socios', async () => (await this.acceso.leer('socios')).map((r) => mapSocio(r as never)).filter((s: Socio) => (s.lineaNegocio ?? 'montada_sound') === 'montada_sound'));
  movimientos = () => this.una('movimientos', async () => { const ids = new Set((await this.socios()).map((s) => s.id)); return (await this.acceso.leer('movimientos_socios')).map((r) => mapMovimientoSocio(r as never)).filter((m: MovimientoSocio) => ids.has(m.socioId)); });
  cuentas = () => this.una('cuentas', async () => (await this.acceso.leer<RawCuenta>('cuentas_caja')).map(mapCuenta) as CuentaCaja[]);
  saldos = () => this.una('saldos', async () => (await this.acceso.leer<RawSaldo>('saldos_caja')).map(mapSaldo) as SaldoCaja[]);
  porcentajes = () => this.una('porcentajes', async () => (await this.acceso.leer<RawPorcentaje>('reparto_sublineas', 'sublinea,socio_id,porcentaje,desde')).map(mapPorcentaje) as PorcentajeSublinea[]);
  asignaciones = () => this.una('asignaciones', async () => (await this.acceso.leer<RawAsignacion>('reparto_asignaciones', 'movimiento_id,anio,trimestre,sublinea,importe')).map(mapAsignacion) as AsignacionReparto[]);
  colchon = () => this.una('colchon', async () => Number((await this.acceso.leer('ajustes_linea', 'valor', { clave: 'colchon_caja' }))[0]?.valor ?? 5000) || 5000);
  deuda = () => this.una('deuda', async () => leerDeuda((await this.acceso.leer('ajustes_linea', 'valor', { clave: CLAVE_DEUDA }))[0]?.valor));
  cajaDesde = () => this.una('cajaDesde', async () => leerFecha((await this.acceso.leer('ajustes_linea', 'valor', { clave: CLAVE_CAJA_DESDE }))[0]?.valor));
  /** Caja calculada (la misma que la app): último saldo real + cobros − pagos posteriores. */
  async caja(hoy: string) {
    const [cuentas, saldos, desde, ingresos, gastos, gastosEvento, movimientosSocios, socios, facturas, equipo] = await Promise.all([this.cuentas(), this.saldos(), this.cajaDesde(), this.ingresos(), this.gastos(), this.gastosEvento(), this.movimientos(), this.socios(), this.facturas(), this.equipo()]);
    const est = cajaCalculada(cuentas, saldos, movimientosMontada({ ingresos, gastos, gastosEvento, movimientosSocios, socios, facturas, equipo }), hoy, desde);
    return { est, saldoCaja: est.filas.some((f) => f.calculado !== null) ? est.total : null };
  }
  enlaces = () => this.una('enlaces', async () => this.acceso.leer<{ factura_id: string; ingreso_id: string }>('factura_eventos', 'factura_id,ingreso_id'));
  equipo = () => this.una('equipo', async () => (await this.acceso.leer('equipo')).map((r) => mapEquipo(r as never)).filter((e: Equipo) => e.area === 'montada'));
  /** También los eliminados de la lista: siguen contando en las métricas. */
  leadsMetricas = () => this.una('leadsMetricas', async () => (await this.acceso.leer<Lead>('sound_leads', '*')).map((l) => ({ ...l, contacto: l.contacto ?? '', canal: l.canal ?? '' })));
  leads = () => this.una('leads', async () => (await this.acceso.leer<Lead>('sound_leads', '*', { eliminado: false })).map((l) => ({ ...l, contacto: l.contacto ?? '', canal: l.canal ?? '' })));
  presupuestos = () => this.una('presupuestos', async () => this.acceso.leer<Record<string, unknown>>('presupuestos', 'id,numero,linea_negocio,contenido,revision'));
  contratos = () => this.una('contratos', async () => this.acceso.leer<Record<string, unknown>>('sound_contracts'));
  clientes = () => this.una('clientes', async () => this.acceso.leer<Record<string, unknown>>('crm_sound_clientes', '*,cliente:clientes(*)', { eliminado_en: null, carpeta_cliente: true }));
  descartados = () => this.una('descartados', () => this.acceso.descartados());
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
    const data = await ctx.acceso.repetida(clave);
    if (data) return ok({ repetido: true, aviso: 'Esta clave de idempotencia ya se usó: no se ha vuelto a guardar.', resultado: data.resultado });
  }
  const resultado = await aplicar();
  const apuntado = await ctx.acceso.apuntarHistorial({ herramienta, entidad: plan.entidad, entidad_id: plan.entidadId ?? (resultado as { id?: string })?.id ?? null, antes: plan.antes ?? null, despues: plan.despues });
  if (clave) await ctx.acceso.recordar(clave, herramienta, resultado);
  if (!apuntado) return ok({ ...(resultado as object), aviso_historial: 'El cambio SÍ se ha guardado, pero no se pudo apuntar en el Historial. No lo repitas.' });
  return ok(resultado);
}
