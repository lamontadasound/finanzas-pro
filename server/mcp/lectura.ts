// Herramientas de lectura del conector MCP de La Montada.
import { aPagarGasto, aPagarGastoEvento } from '../../src/lib/pagoGasto';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Datos, ok, noDisponible, paginar, enRango, contiene, importe, r2, type Contexto } from './datos';
import { cobrosDeIngreso, desglosePendiente } from '../../src/lib/cobros';
import { cobradoDe, pendienteDe } from '../../src/lib/contabilidad';
import { gastoEventoConIVA, gastoEventoSinIVA } from '../../src/lib/ingresoRentabilidad';
import { sublineaDeIngreso, labelSublinea, resultadosPorSublinea, SUBLINEAS, type SublineaId } from '../../src/lib/sublineas';
import { diasEntre } from '../../src/lib/caja';
import { calcularReparto, trimestre, trimestreDe, porcentajesVigentes } from '../../src/lib/repartoTrimestre';
import { construirMovimientos, construirPendientes, conSaldo, filtrarMovimientos, totalesMov } from '../../src/lib/movimientos';
import { faltasDetalladas, pendientesDeCompletar, estaCerrado } from '../../src/lib/cierreEvento';
import { CANALES, MOTIVOS, PERSONAS_CRM, SERVICIOS_PEDIDOS, serviciosDe, diasSinEscribir, metricasCRM, respuesta, tocaEscribir, type GrupoCRM } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';
import { enRojo, momento, primerAviso, sinContactar } from '../../src/lib/crmAvisos';
import { ETIQUETA_REVISAR, dominio, enMadrid } from '../../src/lib/crmEntrada';
import { calcularAvisos } from '../../src/lib/avisos';
import { sinCapital, ingresosDeCapital } from '../../src/lib/aportaciones';
import { soundResults, soundResultsDeSublinea, soundTrimestres } from '../../src/lib/resultados';
import { cobradoPorTrabajo } from '../../src/lib/sociosTrabajo';
import type { Gasto, GastoEvento, Ingreso } from '../../src/types';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha en formato AAAA-MM-DD');
const Pag = { limit: z.number().int().min(1).max(200).optional().describe('Máximo de filas (1–200, por defecto 50)'), cursor: z.string().optional().describe('Cursor devuelto por la llamada anterior para seguir') };
const Sub = z.enum(['principal', 'casino', 'instalaciones']).describe('Sublínea: principal (= Audiovisual), casino o instalaciones');
const activo = (i: Ingreso) => i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto';

export async function eventosNegocio(d: Datos) { return sinCapital((await d.ingresos()).filter(activo), await d.movimientos()); }

export function cobrosDe(i: Ingreso) {
  return cobrosDeIngreso(i).map((c) => ({
    pago: c.tipo === 'Reserva' ? 'reserva' : c.tipo === 'Segunda reserva' ? 'reserva2' : 'resto', tipo: c.tipo,
    fecha: c.sinFecha ? null : c.fecha.slice(0, 10), metodo: c.metodo ?? null,
    cuenta_id: c.tipo === 'Reserva' ? i.cuentaReserva ?? null : c.tipo === 'Segunda reserva' ? i.cuentaReserva2 ?? null : i.cuentaPago ?? null,
    ...importe(c.base, c.iva, c.importe),
  }));
}
export const eventoResumen = (i: Ingreso) => ({
  id: i.id, fecha: i.fechaEvento?.slice(0, 10), ...(i.fechaFin && { fecha_fin: i.fechaFin }), ...(i.ubicacion && { ubicacion: i.ubicacion }), concepto: i.concepto, cliente: i.cliente, tipo: i.tipoEvento,
  sublinea: labelSublinea(sublineaDeIngreso(i)), iva_pct: i.porcentajeIVA, ...importe(i.baseImponible, i.importeIVA, i.total),
  cobrado: r2(cobradoDe(i)), pendiente: r2(pendienteDe(i)), estado_pago: i.estadoPago, estado_cierre: i.estadoCierre ?? 'abierto',
  responsable_socio_id: i.responsableSocioId ?? null,
});
export const gastoEventoOut = (g: GastoEvento) => ({
  id: g.id, tipo: 'evento', evento_id: g.ingresoId, fecha: g.fecha, concepto: g.concepto, categoria: g.categoria, proveedor: g.proveedor ?? null,
  ...importe(gastoEventoSinIVA(g), gastoEventoConIVA(g) - gastoEventoSinIVA(g), gastoEventoConIVA(g)),
  iva_pct: g.sinIva ? 'sin IVA' : g.porcentajeIVA ?? null, sin_desglose_iva: g.baseImponible == null && g.importeIVA == null && !g.sinIva,
  fecha_pago: g.fechaPago ?? null, a_quien: g.tipoProveedor ?? null, retencion_pct: g.porcentajeRetencion ?? null, a_pagar: aPagarGastoEvento(g),
  estado_pago: g.estadoPago ?? null, metodo: g.metodoPago ?? null, socio_id: g.socioId ?? null, cuenta_id: g.cuentaId ?? null, pagado_por: g.pagadoPor ?? null,
});
export const gastoGeneralOut = (g: Gasto) => ({
  id: g.id, tipo: 'general', fecha: g.fecha, fecha_pago: g.fechaPago ?? null, concepto: g.concepto, categoria: g.categoria, proveedor: g.proveedor ?? null,
  ...importe(g.baseImponible, g.importeIVA, g.total), iva_pct: g.porcentajeIVA, deducible: g.deducible,
  a_quien: g.tipoProveedor ?? null, retencion_pct: g.porcentajeRetencion ?? null, a_pagar: aPagarGasto(g),
  estado_pago: g.estadoPago, metodo: g.metodoPago, socio_id: g.socioId ?? null, cuenta_id: g.cuentaId ?? null, pagado_por: g.pagadoPor ?? null,
});

export async function panel(ctx: Contexto, d: Datos) {
  const hoy = ctx.hoy;
  const ingresos = await eventosNegocio(d);
  const ids = new Set(ingresos.map((i) => i.id));
  const [generales, gEv, porcentajes, colchon, socios, movs, cajaD] = await Promise.all([d.gastos(), d.gastosEvento(), d.porcentajes(), d.colchon(), d.socios(), d.movimientos(), d.caja(hoy)]);
  const gastosEvento = gEv.filter((g) => ids.has(g.ingresoId));
  const caja = cajaD.est;
  let vencido = 0, futuro = 0;
  for (const i of ingresos) { const p = pendienteDe(i); if (p > 0.01) { if (i.fechaEvento.slice(0, 10) < hoy) vencido += p; else futuro += p; } }
  const porPagar = generales.filter((g) => g.estadoPago === 'pendiente').reduce((a, g) => a + aPagarGasto(g), 0) + gastosEvento.filter((g) => g.estadoPago === 'pendiente').reduce((a, g) => a + aPagarGastoEvento(g), 0);
  const t = trimestreDe(hoy), tq = trimestre(t.year, t.q);
  const benef = (a: string, b: string) => { const ing = ingresos.filter((i) => enRango(i.fechaEvento, a, b)); const s = new Set(ing.map((i) => i.id)); return resultadosPorSublinea(ing, generales.filter((g) => enRango(g.fecha, a, b)), gastosEvento.filter((g) => s.has(g.ingresoId))); };
  const bt = benef(tq.inicio, tq.fin), ba = benef(`${t.year}-01-01`, `${t.year}-12-31`);
  const fin12 = new Date(`${hoy}T12:00:00Z`); fin12.setUTCMonth(fin12.getUTCMonth() + 12);
  const cartera = ingresos.filter((i) => i.fechaEvento.slice(0, 10) > hoy && i.fechaEvento.slice(0, 10) <= fin12.toISOString().slice(0, 10));
  const reparto = calcularReparto({ year: t.year, q: t.q, ingresos, generales, gastosEvento, socios, movimientos: movs, porcentajes, colchon, asignaciones: await d.asignaciones(), deuda: await d.deuda(), saldoCaja: cajaD.saldoCaja });
  return {
    fecha: hoy,
    banco: { calculada: caja.activa, total: caja.total, ultimo_apunte: caja.ultimoApunte ?? null, movimientos_sin_cuenta: caja.sinCuenta.length, cuentas: caja.filas.map((f) => ({ cuenta: f.cuenta.nombre, saldo: f.calculado, saldo_real: f.ultimo?.importe ?? null, fecha: f.ultimo?.fecha ?? null, dias_sin_actualizar: f.dias })) },
    por_cobrar: { vencido: r2(vencido), futuro: r2(futuro), total: r2(vencido + futuro) },
    por_pagar: r2(porPagar),
    beneficio_sin_iva: { trimestre: tq.etiqueta, trimestre_total: r2(bt.reduce((a, s) => a + s.beneficio, 0)), anio: t.year, anio_total: r2(ba.reduce((a, s) => a + s.beneficio, 0)), por_sublinea_trimestre: bt.map((s) => ({ sublinea: s.label, beneficio: s.beneficio })) },
    cartera_12_meses: { eventos: cartera.length, base: r2(cartera.reduce((a, i) => a + i.baseImponible, 0)) },
    reparto_pendiente: { trimestre: tq.etiqueta, hay_reparto: !reparto.sinReparto, beneficio_para_la_deuda: reparto.aDeuda, maximo_repartible: reparto.maximo, colchon, por_socio: reparto.filas.map((f) => ({ socio: f.socio.nombre, le_toca: f.corresponde, retirado: f.retirado, pendiente: f.pendiente })) },
  };
}

/** Un lead para Claude: nunca lleva nombre, teléfono, correo, NIF ni comentarios. */
export const leadOut = (l: Lead, hoy: string) => ({
  id: l.id, lead: `Lead #${l.numero}`, canal: l.canal === 'Otro' ? `Otro: ${l.canal_otro ?? ''}` : l.canal || null, recomendado_por: l.recomendado_por || null, entrada: l.fecha, hora_entrada: l.hora_entrada?.slice(0, 5) ?? null,
  servicios: serviciosDe(l), ...(l.servicios_ofrecidos?.some((s) => !(SERVICIOS_PEDIDOS as readonly string[]).includes(s)) && { detalle_servicios: l.servicios_ofrecidos }), tipo_evento: l.servicio, fecha_evento: l.fecha_evento ?? null, zona: l.zona || null, invitados: l.invitados ?? null, presupuesto: l.presupuesto_importe ?? null, precio_acordado: l.precio_acordado ?? null,
  atiende: l.contacto || null, primera_respuesta: l.primer_contacto ?? null, primera_respuesta_horas: respuesta(l)?.horas ?? null, ultimo_contacto: l.ultimo_contacto ?? null, seguimientos: l.seguimientos ?? 0,
  dias_sin_escribir: l.estado === 'pendiente' ? diasSinEscribir(l, hoy) : null, estado: l.estado === 'no_convertido' ? 'perdido' : l.estado, motivo_perdida: l.motivo_perdida ? MOTIVOS[l.motivo_perdida] : null, anonimo: !!l.anonimizado_en,
});

export async function avisosActivos(ctx: Contexto, d: Datos) {
  const ingresos = await eventosNegocio(d);
  const ids = new Set(ingresos.map((i) => i.id));
  const [gastos, gEv, fs, en, descartados] = await Promise.all([d.gastos(), d.gastosEvento(), d.facturas(), d.enlaces(), d.descartados()]);
  const facturasDe = (id: string) => { const s = new Set(en.filter((e) => e.ingreso_id === id).map((e) => e.factura_id)); return fs.filter((f) => (f.ingresoId === id || s.has(f.id)) && f.tipo === 'emitida' && f.estado !== 'borrador' && f.estado !== 'anulada'); };
  const m = '/lineas/montada-sound';
  const deLeads = (await d.leads()).filter((l) => tocaEscribir(l, ctx.hoy)).map((l) => ({ tipo: 'lead_volver' as const, id: l.id, titulo: `Volver a escribir a Lead #${l.numero}`, detalle: `${diasSinEscribir(l, ctx.hoy)} días sin escribirle · ${l.contacto || 'sin asignar'}`, dias: diasSinEscribir(l, ctx.hoy), importe: undefined }));
  return [...deLeads, ...calcularAvisos({ ingresos, gastos, gastosEvento: gEv.filter((g) => ids.has(g.ingresoId)), hoy: ctx.hoy, facturasDe, rutaEventos: `${m}/eventos`, rutaGastos: `${m}/gastos`, rutaGastosEvento: `${m}/gastos-eventos`, rutaPagos: `${m}/pagos` })]
    .map((a) => ({ id: `${a.tipo}:${a.id}`, tipo: a.tipo, titulo: a.titulo, detalle: a.detalle, dias: a.dias ?? null, importe: a.importe ?? null }))
    .filter((a) => !descartados.has(a.id));
}

export function registrarLectura(server: McpServer, ctx: () => Contexto) {
  const D = () => new Datos(ctx().acceso);
  const reg = (name: string, description: string, inputSchema: Record<string, z.ZodTypeAny>, fn: (a: any, c: Contexto, d: Datos) => Promise<ReturnType<typeof ok>>) =>
    server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint: true } }, async (a: any) => { const c = ctx(); try { return await fn(a, c, D()); } catch (e) { return { content: [{ type: 'text', text: JSON.stringify({ error: e instanceof Error ? e.message : String(e) }) }], isError: true }; } });

  reg('get_overview', 'Panel de La Montada: dinero en banco (por cuenta y fecha del último saldo), por cobrar (vencido y futuro), por pagar, beneficio sin IVA del trimestre y del año (también por sublínea), cartera de los próximos 12 meses, reparto pendiente por socio en el trimestre actual y avisos activos. Importes en euros con 2 decimales.', {},
    async (_a, c, d) => ok({ ...(await panel(c, d)), avisos: await avisosActivos(c, d) }));

  reg('list_movements', 'Libro de movimientos: cada entrada (cobros de eventos, aportaciones de socios) y salida (gastos pagados, repartos y retiradas) con base, IVA, total y saldo acumulado desde el primer saldo apuntado en Caja. Orden: más reciente primero.', {
    desde: Fecha.optional().describe('Desde (AAAA-MM-DD)'), hasta: Fecha.optional().describe('Hasta (AAAA-MM-DD)'), tipo: z.enum(['Entrada', 'Salida']).optional(),
    cuenta: z.string().optional().describe('Nombre o id de la cuenta (Revolut, Papel, Revolut Casino, CaixaBank…)'), categoria: z.string().optional(), sublinea: Sub.optional(), socio: z.string().optional().describe('Nombre o id del socio'), texto: z.string().optional(), ...Pag,
  }, async (a, _c, d) => {
    const [ingresos, gastos, gEv, movs, socios, cuentas, saldos, facturas] = await Promise.all([d.ingresos(), d.gastos(), d.gastosEvento(), d.movimientos(), d.socios(), d.cuentas(), d.saldos(), d.facturas()]);
    const cap = ingresosDeCapital(movs);
    const primera = [...saldos].sort((x, y) => x.fecha.localeCompare(y.fecha))[0]?.fecha;
    const inicio = primera ? { fecha: primera, importe: r2(saldos.filter((s) => s.fecha === primera).reduce((x, s) => x + s.importe, 0)) } : undefined;
    const todos = conSaldo(construirMovimientos({ ingresos: ingresos.filter(activo), gastos, gastosEvento: gEv, movimientosSocios: movs, socios, facturas }), inicio).map((m) => (m.origen === 'cobro' && cap.has(m.origenId) ? { ...m, categoria: 'Aportación de capital' } : m));
    const cuentaId = a.cuenta ? cuentas.find((x) => x.id === a.cuenta || x.nombre.toLowerCase() === String(a.cuenta).toLowerCase())?.id ?? '__no__' : undefined;
    const socioId = a.socio ? socios.find((s) => s.id === a.socio || s.nombre.toLowerCase() === String(a.socio).toLowerCase())?.id ?? '__no__' : undefined;
    const f = filtrarMovimientos(todos, { desde: a.desde, hasta: a.hasta, tipo: a.tipo, cuentaId, categoria: a.categoria, sublinea: a.sublinea, socioId, texto: a.texto }).sort((x, y) => y.fecha.localeCompare(x.fecha) || y.id.localeCompare(x.id));
    const nombreCuenta = (id?: string) => cuentas.find((x) => x.id === id)?.nombre ?? null;
    const p = paginar(f.map((m) => ({ fecha: m.fecha, tipo: m.tipo, concepto: m.concepto, evento: m.evento ?? null, evento_id: m.eventoId ?? null, cliente_o_proveedor: m.contraparte ?? null, categoria: m.categoria ?? null, sublinea: m.sublinea ? labelSublinea(m.sublinea) : null, cuenta: nombreCuenta(m.cuentaId), metodo: m.metodo ?? null, ...importe(m.base, m.iva, m.total), saldo_acumulado: m.saldo ?? null, origen: m.origen, origen_id: m.origenId })), a.limit, a.cursor);
    return ok({ totales: totalesMov(f), saldo_inicial: inicio ?? null, ...p });
  });

  reg('list_events', 'Eventos de La Montada con importe (base, IVA, total), cobrado, pendiente, estado de pago y de cierre. Las aportaciones de capital de los socios no aparecen como eventos.', {
    desde: Fecha.optional(), hasta: Fecha.optional(), tipo: z.string().optional().describe('Tipo de evento: Boda, Casino, Instalación…'), sublinea: Sub.optional(),
    estado: z.enum(['abierto', 'cerrado', 'anulado']).optional(), cliente: z.string().optional(), texto: z.string().optional(), ...Pag,
  }, async (a, _c, d) => {
    const base = a.estado === 'anulado' ? (await d.ingresos()).filter((i) => i.estadoPago === 'cancelado') : await eventosNegocio(d);
    const xs = base.filter((i) => enRango(i.fechaEvento, a.desde, a.hasta) && (!a.tipo || contiene(i.tipoEvento, a.tipo)) && (!a.sublinea || sublineaDeIngreso(i) === a.sublinea)
      && (!a.estado || a.estado === 'anulado' || (a.estado === 'cerrado') === estaCerrado(i)) && contiene(i.cliente, a.cliente) && contiene(`${i.concepto} ${i.cliente} ${i.notas ?? ''}`, a.texto))
      .sort((x, y) => y.fechaEvento.localeCompare(x.fechaEvento));
    return ok(paginar(xs.map(eventoResumen), a.limit, a.cursor));
  });

  reg('get_event', 'Un evento completo: datos, cobros (reservas y resto, con fecha, método y cuenta), gastos, facturas vinculadas con la diferencia facturado − evento, contratos y presupuestos del cliente, notas y lo que le falta para poder cerrarse.', { id: z.string().describe('Id del evento') },
    async (a, _c, d) => {
      const i = (await d.ingresos()).find((x) => x.id === a.id);
      if (!i) return ok({ error: 'Evento no encontrado o sin permiso' });
      const [gEv, fs, contratos, presupuestos] = await Promise.all([d.gastosEvento(), d.facturasDe(i.id, false), d.contratos(), d.presupuestos()]);
      const gastos = gEv.filter((g) => g.ingresoId === i.id);
      const fiscales = fs.filter((f) => f.tipo === 'emitida' && f.estado !== 'borrador' && f.estado !== 'anulada');
      const facturado = r2(fiscales.reduce((s, f) => s + (f.baseImponible || 0), 0));
      const cli = (i.cliente ?? '').toLowerCase().trim();
      return ok({
        ...eventoResumen(i), notas: i.notas ?? null, no_factura: !!i.sinFactura, motivo_no_factura: i.motivoSinFactura ?? null,
        cobros: cobrosDe(i), gastos: gastos.map(gastoEventoOut),
        facturas: fs.map((f) => ({ id: f.id, numero: f.numero || null, estado: f.estado, fecha: f.fecha, ...importe(f.baseImponible, f.importeIVA, f.total) })),
        facturado_sin_iva: facturado, diferencia_facturado_menos_evento: r2(facturado - i.baseImponible),
        contratos: contratos.filter((k) => String((k.contenido as { cliente?: string })?.cliente ?? '').toLowerCase().trim() === cli && cli).map((k) => ({ id: k.id, titulo: k.titulo, tipo: k.tipo })),
        presupuestos: presupuestos.filter((p) => String((p.contenido as { cliente?: string })?.cliente ?? '').toLowerCase().trim() === cli && cli).map((p) => ({ id: p.id, numero: p.numero })),
        falta_para_cerrar: faltasDetalladas(i).map((f) => f.texto), sin_completar: pendientesDeCompletar(i, gEv, fiscales.length).map((f) => f.texto),
      });
    });

  reg('list_receivables', 'Lo pendiente de cobro por evento, con días de antigüedad desde la fecha del evento (negativo = todavía no ha pasado).', { vencidos: z.boolean().optional().describe('true = solo eventos ya pasados'), desde: Fecha.optional(), hasta: Fecha.optional(), ...Pag },
    async (a, c, d) => {
      const xs = (await eventosNegocio(d)).filter((i) => pendienteDe(i) > 0.01 && enRango(i.fechaEvento, a.desde, a.hasta) && (!a.vencidos || i.fechaEvento.slice(0, 10) < c.hoy))
        .sort((x, y) => x.fechaEvento.localeCompare(y.fechaEvento))
        .map((i) => { const p = desglosePendiente(i); return { evento_id: i.id, fecha: i.fechaEvento.slice(0, 10), concepto: i.concepto, cliente: i.cliente, pendiente: importe(p.base, p.iva, p.total), dias_desde_evento: diasEntre(i.fechaEvento.slice(0, 10), c.hoy), vencido: i.fechaEvento.slice(0, 10) < c.hoy }; });
      return ok({ total_pendiente: r2(xs.reduce((s, x) => s + x.pendiente.total, 0)), ...paginar(xs, a.limit, a.cursor) });
    });

  reg('list_payables', 'Gastos pendientes de pago (generales y de evento), por fecha prevista.', { ...Pag },
    async (a, _c, d) => { const [g, ge] = await Promise.all([d.gastos(), d.gastosEvento()]); const xs = [...g.filter((x) => x.estadoPago === 'pendiente').map(gastoGeneralOut), ...ge.filter((x) => x.estadoPago === 'pendiente').map(gastoEventoOut)].sort((x, y) => x.fecha.localeCompare(y.fecha)); return ok({ importe_total: r2(xs.reduce((s, x) => s + x.total, 0)), ...paginar(xs, a.limit, a.cursor) }); });

  reg('list_expenses', 'Gastos de evento o generales con base, IVA, total, estado de pago, socio (si es un pago a un socio por trabajar) y cuenta.', {
    desde: Fecha.optional(), hasta: Fecha.optional(), tipo: z.enum(['evento', 'general']).optional(), categoria: z.string().optional(), socio: z.string().optional(),
    estado_pago: z.enum(['pendiente', 'pagado']).optional(), sin_iva: z.boolean().optional().describe('true = solo gastos sin desglose de IVA (por corregir)'), ...Pag,
  }, async (a, _c, d) => {
    const [g, ge, socios] = await Promise.all([d.gastos(), d.gastosEvento(), d.socios()]);
    const socioId = a.socio ? socios.find((s) => s.id === a.socio || s.nombre.toLowerCase() === String(a.socio).toLowerCase())?.id ?? '__no__' : undefined;
    let xs = [...(a.tipo !== 'evento' ? g.map(gastoGeneralOut) : []), ...(a.tipo !== 'general' ? ge.map(gastoEventoOut) : [])];
    xs = xs.filter((x) => enRango(x.fecha, a.desde, a.hasta) && (!a.categoria || contiene(x.categoria, a.categoria)) && (!socioId || x.socio_id === socioId) && (!a.estado_pago || x.estado_pago === a.estado_pago) && (!a.sin_iva || ('sin_desglose_iva' in x && x.sin_desglose_iva)))
      .sort((x, y) => y.fecha.localeCompare(x.fecha));
    return ok({ suma: importe(xs.reduce((s, x) => s + x.base, 0), xs.reduce((s, x) => s + x.iva, 0), xs.reduce((s, x) => s + x.total, 0)), ...paginar(xs, a.limit, a.cursor) });
  });

  reg('list_invoices', 'Facturas de La Montada (emitidas y recibidas) con número, estado, fecha, cliente y base/IVA/total.', { desde: Fecha.optional(), hasta: Fecha.optional(), cliente: z.string().optional(), estado: z.string().optional().describe('borrador, emitida, cobrada, anulada…'), ...Pag },
    async (a, _c, d) => ok(paginar((await d.facturas()).filter((f) => enRango(f.fecha, a.desde, a.hasta) && contiene(f.cliente, a.cliente) && (!a.estado || f.estado === a.estado)).sort((x, y) => (y.fecha ?? '').localeCompare(x.fecha ?? '')).map((f) => ({ id: f.id, numero: f.numero || null, tipo: f.tipo, estado: f.estado, fecha: f.fecha, cliente: f.cliente, ...importe(f.baseImponible, f.importeIVA, f.total) })), a.limit, a.cursor)));

  reg('get_invoice', 'Una factura con su concepto, importes, cliente y eventos vinculados.', { id: z.string() }, async (a, _c, d) => {
    const f = (await d.facturas()).find((x) => x.id === a.id); if (!f) return ok({ error: 'Factura no encontrada' });
    const en = (await d.enlaces()).filter((e) => e.factura_id === f.id).map((e) => e.ingreso_id);
    return ok({ id: f.id, numero: f.numero || null, tipo: f.tipo, estado: f.estado, fecha: f.fecha, cliente: f.cliente, concepto: f.concepto, ...importe(f.baseImponible, f.importeIVA, f.total), iva_pct: f.porcentajeIVA, eventos: [...new Set([...(f.ingresoId ? [f.ingresoId] : []), ...en])], drive: f.driveLink ?? null });
  });

  reg('get_invoice_pdf', 'Enlace al PDF de una factura emitida (el archivo guardado en Drive).', { id: z.string() }, async (a, _c, d) => {
    const f = (await d.facturas()).find((x) => x.id === a.id); if (!f) return ok({ error: 'Factura no encontrada' });
    return f.driveLink ? ok({ numero: f.numero, url: f.driveLink, aviso: 'Enlace de Google Drive (requiere acceso a la carpeta).' }) : noDisponible('esta factura no tiene PDF subido a Drive; se genera desde la app (Facturas → Ver PDF).');
  });

  reg('check_invoice_numbering', 'Revisa la numeración de las facturas emitidas de un año: huecos, números fuera de orden de fecha y anuladas.', { anio: z.number().int().min(2000).max(2100) }, async (a, _c, d) => {
    const fs = (await d.facturas()).filter((f) => f.tipo === 'emitida' && f.numeroSecuencial != null && (f.fecha ?? '').startsWith(String(a.anio))).sort((x, y) => (x.numeroSecuencial ?? 0) - (y.numeroSecuencial ?? 0));
    if (!fs.length) return ok({ anio: a.anio, facturas: 0, aviso: 'Sin facturas numeradas ese año.' });
    const nums = fs.map((f) => f.numeroSecuencial as number), huecos: number[] = [];
    for (let n = nums[0]; n <= nums[nums.length - 1]; n++) if (!nums.includes(n)) huecos.push(n);
    const desorden = fs.filter((f, k) => k > 0 && (f.fecha ?? '') < (fs[k - 1].fecha ?? '')).map((f) => ({ numero: f.numero, fecha: f.fecha }));
    return ok({ anio: a.anio, facturas: fs.length, primero: nums[0], ultimo: nums[nums.length - 1], huecos, fuera_de_orden: desorden, anuladas: fs.filter((f) => f.estado === 'anulada').map((f) => f.numero), aviso: 'Solo facturas de La Montada: si la numeración se comparte con otras líneas, los huecos pueden ser facturas de esas líneas.' });
  });

  reg('list_budgets', 'Presupuestos de La Montada con número, cliente y estado.', { estado: z.string().optional(), ...Pag }, async (a, _c, d) => ok(paginar((await d.presupuestos()).map((p) => { const c = p.contenido as Record<string, any>; return { id: p.id, numero: p.numero, cliente: c?.cliente ?? null, titulo: c?.titulo ?? null, fecha: c?.fecha ?? null, estado: c?.estado ?? null, revision: p.revision }; }).filter((p) => !a.estado || p.estado === a.estado).sort((x, y) => Number(y.numero) - Number(x.numero)), a.limit, a.cursor)));
  reg('get_budget', 'Un presupuesto completo (conceptos, IVA y totales).', { id: z.string() }, async (a, _c, d) => { const p = (await d.presupuestos()).find((x) => x.id === a.id); return ok(p ?? { error: 'Presupuesto no encontrado' }); });
  reg('list_contracts', 'Contratos (bodas y eventos, alquileres, casino, instalaciones).', { tipo: z.string().optional(), ...Pag }, async (a, _c, d) => ok(paginar((await d.contratos()).filter((k) => !a.tipo || contiene(String(k.tipo), a.tipo) || contiene(String((k.contenido as any)?.plantilla ?? ''), a.tipo)).map((k) => ({ id: k.id, titulo: k.titulo, tipo: k.tipo, plantilla: (k.contenido as any)?.plantilla ?? null, cliente: (k.contenido as any)?.cliente ?? null, fecha: (k.contenido as any)?.fecha ?? null })), a.limit, a.cursor)));
  reg('get_contract', 'Un contrato con todos sus datos. El PDF se genera en la app (Contratos → Descargar PDF).', { id: z.string() }, async (a, _c, d) => { const k = (await d.contratos()).find((x) => x.id === a.id); return ok(k ? { ...k, pdf: 'No disponible desde el conector: se genera en la app.' } : { error: 'Contrato no encontrado' }); });

  reg('list_clients', 'Clientes de la Base de datos de La Montada.', { texto: z.string().optional(), ...Pag }, async (a, _c, d) => ok(paginar((await d.clientes()).filter((c) => contiene(`${(c.cliente as any)?.nombre ?? ''} ${(c.cliente as any)?.email ?? ''}`, a.texto)).map((c) => ({ id: c.cliente_id, nombre: (c.cliente as any)?.nombre, email: (c.cliente as any)?.email ?? null, telefono: (c.cliente as any)?.telefono ?? null, tipo_servicio: c.tipo_servicio, etapa: c.etapa, fecha_evento: c.fecha_evento ?? null })), a.limit, a.cursor)));
  reg('get_client', 'Un cliente con su historial de eventos y facturas (por nombre).', { id: z.string() }, async (a, _c, d) => {
    const c = (await d.clientes()).find((x) => x.cliente_id === a.id); if (!c) return ok({ error: 'Cliente no encontrado' });
    const nombre = String((c.cliente as any)?.nombre ?? '').toLowerCase().trim();
    const [ing, fs] = await Promise.all([d.ingresos(), d.facturas()]);
    return ok({ ...c, eventos: ing.filter((i) => (i.cliente ?? '').toLowerCase().trim() === nombre).map(eventoResumen), facturas: fs.filter((f) => (f.cliente ?? '').toLowerCase().trim() === nombre).map((f) => ({ id: f.id, numero: f.numero, fecha: f.fecha, estado: f.estado, ...importe(f.baseImponible, f.importeIVA, f.total) })) });
  });

  reg('list_leads', 'Leads del CRM SIN datos personales (aparecen como «Lead #123»): canal, quién recomendó, fechas, servicios pedidos, evento, zona, invitados, importes, responsable, seguimientos, estado y motivo de pérdida.', { estado: z.enum(['pendiente', 'convertido', 'no_convertido', 'cerrado']).optional().describe('no_convertido = Perdido; cerrado = cerrado sin saber el resultado'), canal: z.enum(CANALES).optional(), servicio: z.enum(SERVICIOS_PEDIDOS).optional(), atiende: z.enum(PERSONAS_CRM).optional(), sin_asignar: z.boolean().optional(), desde: Fecha.optional(), hasta: Fecha.optional(), ...Pag },
    async (a, c, d) => ok(paginar((await d.leads()).filter((l) => (!a.estado || l.estado === a.estado) && (!a.canal || l.canal === a.canal) && (!a.servicio || serviciosDe(l).includes(a.servicio)) && (!a.atiende || l.contacto === a.atiende) && (!a.sin_asignar || !l.contacto.trim()) && enRango(l.fecha, a.desde, a.hasta)).sort((x, y) => y.fecha.localeCompare(x.fecha)).map((l) => leadOut(l, c.hoy)), a.limit, a.cursor)));
  reg('list_inbound_emails', 'Correos recibidos por la entrada automática del CRM y qué se hizo con cada uno (lead creado, añadido a un lead, ignorado con su motivo, error para reprocesar). Sin datos personales: solo el dominio del remitente y el número de lead.', {
    resultado: z.enum(['lead_creado', 'actividad', 'ignorado', 'error', 'pendiente']).optional(), desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), limit: z.number().int().min(1).max(200).optional(),
  }, async (a, c, d) => {
    const [cs, ls] = await Promise.all([c.acceso.leer<Record<string, any>>('crm_correos', 'id,recibido_en,de,canal,resultado,motivo,lead_id,adjuntos,datos,intentos'), d.leads()]);
    const num = new Map(ls.map((l) => [l.id, l.numero]));
    const out = cs.filter((x) => (!a.resultado || x.resultado === a.resultado) && (!a.desde || enMadrid(x.recibido_en).fecha >= a.desde)).sort((x, y) => String(y.recibido_en).localeCompare(String(x.recibido_en))).slice(0, a.limit ?? 50)
      .map((x) => ({ id: x.id, recibido: x.recibido_en, remitente_dominio: dominio(String(x.de)) || null, canal: x.canal, resultado: x.resultado, motivo: String(x.motivo).replace(/Lead #\d+/g, (m) => m), lead: x.lead_id ? `Lead #${num.get(x.lead_id) ?? '¿?'}` : null, lead_id: x.lead_id, adjuntos: (x.adjuntos ?? []).length, revisar: (x.datos?.revisar ?? []).map((k: string) => ETIQUETA_REVISAR[k] ?? k), intentos: x.intentos }));
    const cuenta = (r: string) => cs.filter((x) => x.resultado === r).length;
    return ok({ total: cs.length, por_resultado: { lead_creado: cuenta('lead_creado'), actividad: cuenta('actividad'), ignorado: cuenta('ignorado'), error: cuenta('error'), pendiente: cuenta('pendiente') }, correos: out });
  });
  reg('list_crm_alerts', 'Avisos del CRM ahora mismo: leads pendientes de revisar (modo revisión), sin contactar (en rojo desde las 10:00 del día siguiente), primer aviso del día pendiente, los que cumplen 7 días, y los avisos enviados en los últimos 7 días. Sin datos personales.', { atiende: z.enum(PERSONAS_CRM).optional() }, async (a, c, d) => {
    const m = enMadrid(new Date()), ahora = momento(m.fecha, m.hora);
    const cfg = (await c.acceso.leer<{ automatico: boolean; automatico_desde: string | null }>('crm_config', 'automatico,automatico_desde'))[0], desde = cfg?.automatico ? cfg.automatico_desde : null;
    const rojo = (l: Lead) => !!desde && l.fecha >= desde && enRojo(l, ahora);
    const ls = (await d.leads()).filter((l) => !l.anonimizado_en && l.estado === 'pendiente' && (!a.atiende || l.contacto === a.atiende));
    const acts = await c.acceso.leer<Record<string, any>>('crm_actividades', 'lead_id,creado_en,tipo,texto', { tipo: 'aviso' });
    const num = new Map((await d.leads()).map((l) => [l.id, l.numero]));
    const revisados = (await d.leads()).filter((l) => l.origen === 'correo' && l.aprobado_sin_cambios != null);
    const corto = (l: Lead) => ({ ...leadOut(l, c.hoy), ...(l.revisar?.length && { revisar: l.revisar.map((k) => ETIQUETA_REVISAR[k] ?? k) }) });
    return ok({
      momento: ahora,
      pendientes_de_revisar: ls.filter((l) => l.en_revision).map(corto),
      aprobados_sin_cambios_pct: revisados.length ? Math.round((revisados.filter((l) => l.aprobado_sin_cambios).length / revisados.length) * 100) : null,
      crm_automatico: desde ? `encendido desde ${desde}` : 'apagado',
      sin_contactar_en_rojo: ls.filter(rojo).map(corto),
      sin_contactar_hoy: ls.filter((l) => !!desde && l.fecha >= desde && sinContactar(l) && !l.en_revision && !rojo(l)).map((l) => ({ ...corto(l), primer_aviso: primerAviso(l) })),
      cumplen_7_dias: ls.filter((l) => !sinContactar(l) && tocaEscribir(l, c.hoy)).map(corto),
      sin_asignar: ls.filter((l) => !l.contacto.trim()).map(corto),
      avisos_enviados_7_dias: acts.filter((x) => String(x.creado_en) >= new Date(Date.now() - 7 * 86_400_000).toISOString()).sort((x, y) => String(y.creado_en).localeCompare(String(x.creado_en))).slice(0, 100)
        .map((x) => ({ lead: `Lead #${num.get(x.lead_id) ?? '¿?'}`, lead_id: x.lead_id, cuando: x.creado_en, aviso: String(x.texto) })),
    });
  });
  reg('list_followups', 'Avisos de «Volver a escribir»: leads pendientes con 7 días o más sin escribirles, por responsable, sin datos personales.', { atiende: z.enum(PERSONAS_CRM).optional() }, async (a, c, d) => {
    const ls = (await d.leads()).filter((l) => tocaEscribir(l, c.hoy) && (!a.atiende || l.contacto === a.atiende)).map((l) => leadOut(l, c.hoy)).sort((x, y) => (y.dias_sin_escribir ?? 0) - (x.dias_sin_escribir ?? 0));
    return ok({ total: ls.length, por_persona: ls.reduce<Record<string, number>>((m, l) => { const k = l.atiende ?? 'Sin asignar'; m[k] = (m[k] ?? 0) + 1; return m; }, {}), leads: ls });
  });
  reg('get_crm_stats', 'Métricas del CRM en un periodo, contando los leads ya anónimos. Los cerrados (sin saber el resultado) van aparte: conversion_pct es sobre todos los leads y conversion_resultado_conocido_pct solo sobre convertidos + perdidos: leads por canal y mes; conversión por canal, servicio, persona y tiempo de primera respuesta (en horas); quién recomienda; motivos de pérdida; presupuesto medio ganado y perdido.', { desde: Fecha.optional(), hasta: Fecha.optional() }, async (a, _c, d) => {
    const m = metricasCRM((await d.leadsMetricas()).filter((l) => enRango(l.fecha, a.desde, a.hasta)));
    const g = (x: GrupoCRM) => ({ clave: x.clave, leads: x.total, convertidos: x.convertidos, perdidos: x.perdidos, cerrados_sin_resultado: x.cerrados, conversion_resultado_conocido_pct: x.conversionConocida, pendientes: x.pendientes, conversion_pct: x.conversion, importe_ganado: x.importe, importe_medio: x.importeMedio, primera_respuesta_horas: x.respuestaHoras });
    return ok({ total: g(m.total), por_canal: m.canales.map(g), por_servicio: m.servicios.map(g), quien_cierra: m.personas.map(g), por_tiempo_de_respuesta: m.porRespuesta.map(g), quien_recomienda: m.recomendadores.map(g), leads_por_canal_y_mes: m.canalPorMes, motivos_de_perdida: m.motivos, presupuesto_medio: m.presupuestoMedio });
  });

  reg('get_cash', 'Caja de La Montada. Con la caja calculada activada: saldo de cada cuenta = último saldo real apuntado + cobros − pagos posteriores (hasta hoy), movimientos sin cuenta y descuadres de más de 50 €. Avisa de las cuentas con más de 7 días sin apuntar el saldo real.', {}, async (_a, c, d) => {
    const { est: e } = await d.caja(c.hoy);
    return ok({ calculada: e.activa, desde: e.desde, total: e.total, banco: e.banco, efectivo: e.efectivo, ultimo_apunte: e.ultimoApunte ?? null,
      cuentas: e.filas.map((f) => ({ id: f.cuenta.id, cuenta: f.cuenta.nombre, tipo: f.cuenta.tipo, saldo: f.calculado, saldo_real: f.ultimo?.importe ?? null, fecha_saldo_real: f.ultimo?.fecha ?? null, dias: f.dias, sin_actualizar: f.desactualizada, movimientos_desde_saldo_real: f.movimientos.length, descuadre_ultimo_apunte: f.descuadre, descuadrada: f.descuadrada, metodos: f.cuenta.metodos })),
      sin_cuenta: e.sinCuenta.map((m) => ({ fecha: m.fecha, tipo: m.tipo, concepto: m.concepto, total: m.total, metodo: m.metodo ?? null, origen: m.origen, origen_id: m.origenId })) });
  });
  reg('list_cash_history', 'Historial de saldos apuntados en Caja.', { cuenta: z.string().optional().describe('Nombre o id de la cuenta'), ...Pag }, async (a, _c, d) => { const cs = await d.cuentas(); const id = a.cuenta ? cs.find((x) => x.id === a.cuenta || x.nombre.toLowerCase() === String(a.cuenta).toLowerCase())?.id ?? '__no__' : undefined; return ok(paginar((await d.saldos()).filter((s) => !id || s.cuentaId === id).sort((x, y) => y.fecha.localeCompare(x.fecha) || y.createdAt.localeCompare(x.createdAt)).map((s) => ({ id: s.id, cuenta: cs.find((x) => x.id === s.cuentaId)?.nombre ?? null, fecha: s.fecha, importe: s.importe, nota: s.nota ?? null })), a.limit, a.cursor)); });

  reg('get_results', 'Cuenta de resultados de La Montada (ingresos sin IVA − gastos sin IVA) de un año o de todos, total o de una sublínea, y desglose por sublínea.', { periodo: z.string().describe('Año (AAAA) o "todos"'), sublinea: Sub.optional() }, async (a, _c, d) => {
    const cap = { movimientos: await d.movimientos(), facturas: await d.facturas() };
    const [ing, g, ge] = await Promise.all([d.ingresos(), d.gastos(), d.gastosEvento()]);
    const r = soundResultsDeSublinea(ing, g, ge, a.periodo, a.sublinea ?? 'todas', cap);
    const total = soundResults(ing, g, ge, a.periodo, cap);
    return ok({ periodo: a.periodo, sublinea: a.sublinea ? labelSublinea(a.sublinea as SublineaId) : 'todas', ingresos_sin_iva: r.income, gastos_sin_iva: r.expenses, resultado_antes_de_impuestos: r.result, iva_repercutido_estimado: r.outputVat, iva_soportado: r.inputVat, gastos_sin_desglose_iva: total.pending });
  });

  reg('get_vat', 'IVA de un trimestre (modelo 303 estimado): repercutido de las facturas emitidas en el trimestre, soportado de los gastos, a pagar o compensar, y gastos sin desglose de IVA.', { trimestre: z.number().int().min(1).max(4), anio: z.number().int() }, async (a, _c, d) => {
    const [ing, g, ge, fs, movs, eq] = await Promise.all([d.ingresos(), d.gastos(), d.gastosEvento(), d.facturas(), d.movimientos(), d.equipo()]);
    const t = soundTrimestres(ing, g, ge, fs, a.anio, { movimientos: movs }, eq)[a.trimestre - 1];
    return ok({ trimestre: t.etiqueta, desde: t.inicio, hasta: t.fin, iva_repercutido: t.repercutido, facturas_emitidas: t.facturas, iva_soportado: t.soportado, iva_soportado_inversiones: t.ivaInversiones, a_pagar: t.aPagar, resultado_sin_iva: t.resultado, gastos_sin_desglose: t.sinDesglose.map(gastoEventoOut), aviso: 'Estimación para preparar el 303; la declaración la hace la gestoría.' });
  });

  reg('get_partner_split', 'Reparto del trimestre: beneficio por sublínea, lo que toca a cada socio según sus porcentajes, lo retirado, lo pendiente y el máximo repartible con el colchón de caja. En 2026 no hay reparto (todo el beneficio va a la deuda) y desde 2027 se paga primero la deuda que quede.', { trimestre: z.number().int().min(1).max(4), anio: z.number().int() }, async (a, c, d) => {
    const [g, ge, socios, movs, pct, colchon, cajaD] = await Promise.all([d.gastos(), d.gastosEvento(), d.socios(), d.movimientos(), d.porcentajes(), d.colchon(), d.caja(c.hoy)]);
    const r = calcularReparto({ year: a.anio, q: a.trimestre, ingresos: await eventosNegocio(d), generales: g, gastosEvento: ge, socios, movimientos: movs, porcentajes: pct, asignaciones: await d.asignaciones(), deuda: await d.deuda(), colchon, saldoCaja: cajaD.saldoCaja });
    return ok({ trimestre: r.etiqueta, beneficio: r.beneficio, hay_reparto: !r.sinReparto, beneficio_para_la_deuda: r.aDeuda, deuda_restante: r.deudaRestante, por_sublinea: r.sublineas.map((s) => ({ sublinea: s.label, ingresos: s.ingresos, gastos: s.gastos, beneficio: s.beneficio })), socios: r.filas.map((f) => ({ socio: f.socio.nombre, socio_id: f.socio.id, por_sublinea: Object.fromEntries(SUBLINEAS.map((s) => [s.label, f.porSublinea[s.id]])), le_toca: f.corresponde, retirado: f.retirado, retirado_sin_sublinea: f.retiradoPorSublinea.sin, arrastre_trimestres_anteriores: f.arrastre, pendiente_acumulado: f.acumulado })), pendiente_total: r.pendienteTotal, colchon, maximo_repartible: r.maximo, se_puede_repartir_todo: r.cabe });
  });

  reg('list_partner_movements', 'Movimientos de socios: repartos de beneficio, aportaciones y retiradas de capital (con si tienen efecto en caja y la factura o ingreso con que se pagaron).', { socio: z.string().optional(), ...Pag }, async (a, _c, d) => {
    const socios = await d.socios(); const id = a.socio ? socios.find((s) => s.id === a.socio || s.nombre.toLowerCase() === String(a.socio).toLowerCase())?.id ?? '__no__' : undefined;
    return ok(paginar((await d.movimientos()).filter((m) => !id || m.socioId === id).sort((x, y) => y.fecha.localeCompare(x.fecha)).map((m) => ({ id: m.id, socio: socios.find((s) => s.id === m.socioId)?.nombre, fecha: m.fecha, tipo: m.tipo, importe: m.cantidad, concepto: m.concepto, nota: m.observaciones ?? null, sin_efecto_caja: !!m.sinEfectoCaja, factura_id: m.facturaId ?? null, ingreso_id: m.ingresoId ?? null })), a.limit, a.cursor));
  });

  reg('get_partner_work_pay', 'Lo que cada socio ha cobrado por trabajar (gastos marcados con su nombre), sin IVA, en un año y por trimestre. No incluye repartos de beneficio.', { socio: z.string().optional(), anio: z.number().int() }, async (a, _c, d) => {
    const [socios, g, ge] = await Promise.all([d.socios(), d.gastos(), d.gastosEvento()]); const gs = [...g, ...ge];
    const anio = cobradoPorTrabajo(gs, `${a.anio}-01-01`, `${a.anio}-12-31`);
    const qs = ([1, 2, 3, 4] as const).map((q) => { const t = trimestre(a.anio, q); return [t.etiqueta, cobradoPorTrabajo(gs, t.inicio, t.fin)] as const; });
    return ok(socios.filter((s) => !a.socio || s.id === a.socio || s.nombre.toLowerCase() === String(a.socio).toLowerCase()).map((s) => ({ socio: s.nombre, anio: anio.get(s.id) ?? 0, por_trimestre: Object.fromEntries(qs.map(([e, m]) => [e, m.get(s.id) ?? 0])) })));
  });

  reg('list_inventory', 'Inventario de equipo de La Montada con coste, amortización lineal por vida útil y valor actual.', { categoria: z.string().optional(), ...Pag }, async (a, c, d) => ok(paginar((await d.equipo()).filter((e) => contiene(e.categoria, a.categoria)).map((e) => {
    const anos = e.vidaUtil && e.fechaCompra ? Math.max(0, diasEntre(e.fechaCompra.slice(0, 10), c.hoy) / 365.25) : 0;
    const uds = e.cantidad ?? 1, residual = (e.valorResidual ?? 0) * uds, coste = e.baseImponible * uds;
    const amort = e.vidaUtil ? Math.min(coste - residual, ((coste - residual) / e.vidaUtil) * anos) : 0;
    return { id: e.id, nombre: e.nombre, categoria: e.categoria, cantidad: e.cantidad ?? 1, fecha_compra: e.fechaCompra, precio_unidad: importe(e.baseImponible, e.importeIVA, e.total), coste_total: importe(e.baseImponible * uds, e.importeIVA * uds, e.total * uds), vida_util_anos: e.vidaUtil ?? null, amortizado: r2(amort), valor_actual: r2(coste - amort), aviso: e.vidaUtil ? null : 'Sin vida útil: no se amortiza' };
  }), a.limit, a.cursor)));

  reg('get_settings', 'Ajustes de La Montada: porcentajes de reparto por sublínea vigentes, cuentas de caja, colchón y categorías de gasto en uso.', {}, async (_a, c, d) => {
    const [pct, socios, cuentas, colchon, g, ge] = await Promise.all([d.porcentajes(), d.socios(), d.cuentas(), d.colchon(), d.gastos(), d.gastosEvento()]);
    const v = porcentajesVigentes(pct, c.hoy);
    return ok({ porcentajes: Object.fromEntries(SUBLINEAS.map((s) => [s.label, [...v[s.id].entries()].map(([id, p]) => ({ socio: socios.find((x) => x.id === id)?.nombre ?? id, porcentaje: p }))])), historial_porcentajes: pct, cuentas: cuentas.map((x) => ({ id: x.id, nombre: x.nombre, tipo: x.tipo, activa: x.activa })), colchon_caja: colchon, socios: socios.map((s) => ({ id: s.id, nombre: s.nombre })), categorias_gasto_general: [...new Set(g.map((x) => x.categoria))].sort(), categorias_gasto_evento: [...new Set(ge.map((x) => x.categoria))].sort() });
  });

  reg('search', 'Búsqueda en eventos, clientes, facturas, gastos y leads.', { texto: z.string().min(2) }, async (a, _c, d) => {
    const [ing, cl, fs, g, ge, ls] = await Promise.all([d.ingresos(), d.clientes(), d.facturas(), d.gastos(), d.gastosEvento(), d.leads()]); const q = a.texto;
    return ok({
      eventos: ing.filter((i) => contiene(`${i.concepto} ${i.cliente} ${i.notas ?? ''}`, q)).slice(0, 15).map(eventoResumen),
      clientes: cl.filter((c) => contiene(`${(c.cliente as any)?.nombre} ${(c.cliente as any)?.email ?? ''}`, q)).slice(0, 15).map((c) => ({ id: c.cliente_id, nombre: (c.cliente as any)?.nombre })),
      facturas: fs.filter((f) => contiene(`${f.numero} ${f.cliente} ${f.concepto}`, q)).slice(0, 15).map((f) => ({ id: f.id, numero: f.numero, cliente: f.cliente, fecha: f.fecha, total: f.total })),
      gastos: [...g.map(gastoGeneralOut), ...ge.map(gastoEventoOut)].filter((x) => contiene(`${x.concepto} ${x.proveedor ?? ''}`, q)).slice(0, 15),
      // Se puede buscar por el nombre, pero el resultado no lleva datos personales.
      leads: ls.filter((l) => contiene(`${l.nombre} ${l.email} ${l.recomendado_por ?? ''} lead #${l.numero}`, q)).slice(0, 15).map((l) => leadOut(l, _c.hoy)),
    });
  });

  reg('list_alerts', 'Avisos activos (cobros vencidos, gastos pendientes de más de 15 días, eventos a 0 €, cobros sin fecha o futuros, eventos sin cerrar, facturado distinto del evento, leads a los que volver a escribir). Los descartados con dismiss_alert no salen.', {}, async (_a, c, d) => ok(await avisosActivos(c, d)));
  reg('list_tasks', 'Tareas de seguimiento.', { responsable: z.string().optional(), vencidas: z.boolean().optional() }, async () => noDisponible('la app todavía no tiene tareas. Usa list_alerts (eventos sin cerrar) y list_followups (leads a los que volver a escribir).'));
  reg('list_attachments', 'Documentos adjuntos de un evento, gasto o factura.', { tipo: z.enum(['evento', 'gasto', 'cobro', 'factura', 'socio']), id: z.string() }, async (a, c) => {
    const tipo = a.tipo === 'evento' || a.tipo === 'cobro' ? 'ingreso' : a.tipo;
    return ok(await c.acceso.documentos(tipo, a.id));
  });
  reg('get_history', 'Historial de cambios hechos con el conector (quién, cuándo, qué cambió antes y después).', { entidad: z.string().optional(), id: z.string().optional(), desde: Fecha.optional(), ...Pag }, async (a, c) => {
    return ok(paginar(await c.acceso.historial({ entidad: a.entidad, id: a.id, desde: a.desde }), a.limit, a.cursor));
  });
}
