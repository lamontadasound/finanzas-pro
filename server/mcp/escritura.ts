// Herramientas de escritura del conector MCP. Reglas comunes:
// - nunca borran nada; - «dry_run» enseña lo que harían sin guardar;
// - «idempotency_key» evita duplicados si Claude repite la llamada;
// - todo queda en el Historial (tabla mcp_auditoria) con el antes y el después;
// - importes validados (≥ 0, 2 decimales) e IVA solo 0, 4, 10 o 21 %.
import { aplicarDiaDeCobro, elegirProveedor } from '../../src/lib/pagoGasto';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Datos, escribir, ok, fallo, noDisponible, r2, importe, type Contexto, type Respuesta } from './datos';
import { toDbIngreso, toDbGasto, toDbGastoEvento, toDbMovimientoSocio, toDbEquipo, toDbFactura } from '../../src/lib/dbMap';
import { cobradoDe, desgloseCobro, estadoPagoDesdeCobrado, ivaPorCobros, pendienteDe, totalesEvento } from '../../src/lib/contabilidad';
import { aplicarCobro } from '../../src/lib/cobros';
import { faltasDetalladas, pendientesDeCompletar } from '../../src/lib/cierreEvento';
import { validarSaldo, toDbSaldo } from '../../src/lib/caja';
import { nuevoPresupuesto, validarPresupuesto, totalesPresupuesto } from '../../src/lib/presupuestos';
import { CANALES, DIAS_CIERRE, MOTIVOS, PERSONAS_CRM, SERVICIOS_PEDIDOS, cerradoDelContacto, cerrar, diasSinEscribir, errorDeLead, errorDePerdida, escritoHoy, paraCerrar, reabrir, type MotivoPerdida } from '../../src/lib/crm';
import { marcarEtapa } from '../../src/lib/crmAvisos';
import type { Lead } from '../../src/lib/soundLeads';
import { eventoResumen, gastoEventoOut, gastoGeneralOut, leadOut } from './lectura';
import type { Ingreso, Gasto, GastoEvento, MovimientoSocio, Equipo, Factura, PaymentMethod } from '../../src/types';

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha en formato AAAA-MM-DD');
const Euros = z.number().finite().min(0).max(1_000_000).refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'Máximo 2 decimales');
const Iva = z.union([z.literal(0), z.literal(4), z.literal(10), z.literal(21)]).describe('IVA: 0, 4, 10 o 21');
const Metodo = z.enum(['transferencia', 'efectivo', 'tarjeta', 'bizum', 'cheque', 'otro']);
const Comunes = {
  dry_run: z.boolean().optional().describe('true = solo enseña lo que haría, sin guardar nada'),
  idempotency_key: z.string().max(120).optional().describe('Clave única de esta operación: si se repite, no se vuelve a guardar'),
};
const desglose = (base: number, pct: number) => { const iva = r2(base * pct / 100); return { base: r2(base), iva, total: r2(base + iva) }; };

const finValido = (ini: string, fin?: string) => { if (!fin) return {}; if (fin < ini) throw new Error('El último día no puede ser anterior al primero.'); return { fechaFin: fin > ini ? fin : undefined }; };
export function registrarEscritura(server: McpServer, ctx: () => Contexto) {
  const reg = (name: string, description: string, inputSchema: Record<string, z.ZodTypeAny>, fn: (a: any, c: Contexto, d: Datos) => Promise<Respuesta>) =>
    server.registerTool(name, { description, inputSchema: { ...inputSchema, ...Comunes }, annotations: { readOnlyHint: false, destructiveHint: false } }, async (a: any) => {
      const c = ctx();
      try { return await fn(a, c, new Datos(c.acceso)); } catch (e) { return fallo(e instanceof Error ? e.message : String(e)); }
    });
  const guardar = async (tabla: string, fila: object, id?: string) => {
    if (id) await ctx().acceso.actualizar(tabla, id, fila as Record<string, unknown>); else await ctx().acceso.insertar(tabla, fila as Record<string, unknown>);
  };
  const evento = async (d: Datos, id: string) => { const i = (await d.ingresos()).find((x) => x.id === id); if (!i) throw new Error('Evento no encontrado en La Montada o sin permiso.'); return i; };
  const cuentaValida = async (d: Datos, cuenta?: string) => { if (!cuenta) return undefined; const cs = await d.cuentas(); const x = cs.find((k) => k.id === cuenta || k.nombre.toLowerCase() === cuenta.toLowerCase()); if (!x) throw new Error(`Cuenta «${cuenta}» no encontrada. Cuentas: ${cs.map((k) => k.nombre).join(', ')}`); return x.id; };
  const socioValido = async (d: Datos, socio?: string) => { if (!socio) return undefined; const ss = await d.socios(); const x = ss.find((s) => s.id === socio || s.nombre.toLowerCase() === socio.toLowerCase()); if (!x) throw new Error(`Socio «${socio}» no encontrado. Socios: ${ss.map((s) => s.nombre).join(', ')}`); return x.id; };

  // ── Eventos ────────────────────────────────────────────────────────────────
  reg('create_event', 'Crea un evento de La Montada. El importe se da SIN IVA (base) y se calcula el IVA. La sublínea sale del tipo: Casino → Casino, Instalación → Instalaciones, el resto → Audiovisual.', {
    concepto: z.string().min(2).max(200), cliente: z.string().min(1).max(200), fecha: Fecha.describe('Fecha del evento (primer día)'), fecha_fin: Fecha.optional().describe('Último día, solo si dura varios'), ubicacion: z.string().max(300).optional().describe('Dónde es ese día'), tipo: z.string().min(2).max(60).describe('Boda, Evento, Casino, Instalación, Alquiler…'),
    base: Euros.describe('Importe sin IVA'), iva_pct: Iva.default(21), empresa: z.boolean().optional().describe('true si el cliente es empresa'), notas: z.string().max(2000).optional(), responsable: z.string().optional().describe('Socio que lleva el evento'),
  }, async (a, c, d) => {
    const imp = desglose(a.base, a.iva_pct);
    const i: Ingreso = { id: uid(), area: 'montada', lineaNegocio: 'montada_sound', concepto: a.concepto.trim(), cliente: a.cliente.trim(), empresa: !!a.empresa, tipoEvento: a.tipo.trim(), fechaEvento: a.fecha, ...finValido(a.fecha, a.fecha_fin), ubicacion: a.ubicacion?.trim() || undefined,
      baseImponible: imp.base, porcentajeIVA: a.iva_pct, importeIVA: imp.iva, total: imp.total, metodoPago: 'transferencia', estadoPago: 'pendiente', pagosRecibidos: 0, facturaEmitida: false, notas: a.notas, createdAt: new Date().toISOString(),
      estadoCierre: 'abierto', responsableSocioId: await socioValido(d, a.responsable) };
    return escribir(c, 'create_event', a, { entidad: 'evento', entidadId: i.id, despues: eventoResumen(i) }, async () => { await guardar('ingresos', toDbIngreso(i)); return { creado: true, evento: eventoResumen(i) }; });
  });

  reg('update_event', 'Cambia datos de un evento (concepto, cliente, fecha, tipo, importe sin IVA, IVA, notas, responsable). No toca los cobros.', {
    id: z.string(), concepto: z.string().min(2).max(200).optional(), cliente: z.string().min(1).max(200).optional(), fecha: Fecha.optional(), fecha_fin: Fecha.optional().describe('Último día, si dura varios; la misma fecha del evento = un solo día'), ubicacion: z.string().max(300).optional(), tipo: z.string().min(2).max(60).optional(),
    base: Euros.optional(), iva_pct: Iva.optional(), notas: z.string().max(2000).optional(), responsable: z.string().optional(),
  }, async (a, c, d) => {
    const i = await evento(d, a.id);
    if (i.estadoCierre === 'cerrado') throw new Error('El evento está cerrado: reábrelo en la app antes de cambiarlo.');
    const pct = a.iva_pct ?? i.porcentajeIVA, imp = a.base !== undefined || a.iva_pct !== undefined ? desglose(a.base ?? i.baseImponible, pct) : null;
    const n: Ingreso = { ...i, ...(a.concepto && { concepto: a.concepto.trim() }), ...(a.cliente && { cliente: a.cliente.trim() }), ...(a.fecha && { fechaEvento: a.fecha }), ...(a.fecha_fin && finValido(a.fecha ?? i.fechaEvento.slice(0, 10), a.fecha_fin)), ...(a.ubicacion !== undefined && { ubicacion: a.ubicacion.trim() || undefined }), ...(a.tipo && { tipoEvento: a.tipo.trim() }),
      ...(a.notas !== undefined && { notas: a.notas }), ...(imp && { baseImponible: imp.base, porcentajeIVA: pct, importeIVA: imp.iva, total: imp.total }), ...(a.responsable !== undefined && { responsableSocioId: await socioValido(d, a.responsable) }) };
    if (imp && ivaPorCobros(n)) Object.assign(n, totalesEvento(n));
    if (imp) n.estadoPago = estadoPagoDesdeCobrado(n.total, cobradoDe({ ...n, estadoPago: i.estadoPago === 'pagado' ? 'parcial' : i.estadoPago, pagosRecibidos: i.estadoPago === 'pagado' && !i.tieneReserva ? i.total : i.pagosRecibidos }));
    return escribir(c, 'update_event', a, { entidad: 'evento', entidadId: i.id, antes: eventoResumen(i), despues: eventoResumen(n) }, async () => { await guardar('ingresos', toDbIngreso(n), i.id); return { actualizado: true, evento: eventoResumen(n) }; });
  });

  reg('register_payment', 'Apunta un cobro de un evento: «reserva», «reserva2» (segunda reserva) o «resto» (se suma a lo ya cobrado). El importe es la BASE (sin IVA): con_iva=true le suma el IVA del evento y ese total es lo cobrado; con_iva=false si se cobró tal cual, sin IVA. Si el evento va al 0 %, con_iva=true le pone el 21 % solo a esa parte y sube el total del evento. Si el usuario te da lo que entró en el banco, conviértelo antes a base. Recalcula el pendiente y el estado de pago.', {
    evento_id: z.string(), pago: z.enum(['reserva', 'reserva2', 'resto']), importe: Euros.describe('Base del cobro, sin IVA'), con_iva: z.boolean().optional().describe('true = se cobra la base más IVA; false = la base tal cual. Por defecto: true, o false si el evento va al 0 %'), fecha: Fecha, metodo: Metodo, cuenta: z.string().optional().describe('CaixaBank, Efectivo… (por defecto, ninguna)'),
  }, async (a, c, d) => {
    const i = await evento(d, a.evento_id);
    const cuenta = await cuentaValida(d, a.cuenta);
    const conIva = a.con_iva ?? (a.pago === 'resto' ? i.restanteIncluyeIva : undefined) ?? !ivaPorCobros(i);
    const n: Ingreso = { ...i, ...aplicarCobro(i, { pago: a.pago, importe: a.importe, fecha: a.fecha, metodo: a.metodo as PaymentMethod, cuenta, incluyeIva: conIva }) };
    const cobro = desgloseCobro(i, a.importe, conIva);
    const cobradoNuevo = cobradoDe(n);
    return escribir(c, 'register_payment', a, { entidad: 'evento', entidadId: i.id, antes: { cobrado: r2(cobradoDe(i)), pendiente: r2(pendienteDe(i)), estado: i.estadoPago }, despues: { pago: a.pago, base: cobro.base, iva: cobro.iva, total_cobrado: cobro.total, fecha: a.fecha, cobrado: r2(cobradoNuevo), pendiente: r2(pendienteDe(n)), estado: n.estadoPago } },
      async () => { await guardar('ingresos', toDbIngreso(n), i.id); return { cobro_apuntado: true, evento: eventoResumen(n) }; });
  });

  reg('close_event', 'Cierra un evento cuando el cliente lo ha pagado todo. Si queda dinero por cobrar no lo cierra. Lo demás sin completar (factura, método de un cobro, gastos a medias) se devuelve en sin_completar y no lo impide.', { id: z.string() }, async (a, c, d) => {
    const i = await evento(d, a.id);
    if (i.estadoCierre === 'cerrado') return ok({ ya_cerrado: true });
    const faltas = faltasDetalladas(i);
    if (faltas.length) return ok({ cerrado: false, falta: faltas.map((f) => f.texto) });
    const sin_completar = pendientesDeCompletar(i, await d.gastosEvento(), (await d.facturasDe(i.id)).length).map((f) => f.texto);
    const n: Ingreso = { ...i, estadoCierre: 'cerrado', cerradoEn: new Date().toISOString() };
    return escribir(c, 'close_event', a, { entidad: 'evento', entidadId: i.id, antes: { estado_cierre: 'abierto' }, despues: { estado_cierre: 'cerrado' } }, async () => { await guardar('ingresos', toDbIngreso(n), i.id); return { cerrado: true, sin_completar }; });
  });

  // ── Gastos ─────────────────────────────────────────────────────────────────
  reg('create_expense', 'Apunta un gasto. Con evento_id es un gasto de ese evento; sin él, un gasto general. Importe SIN IVA y porcentaje de IVA, o sin_iva=true si se pagó sin factura (técnico, montador…). Si es un pago a un socio por trabajar, indica el socio.', {
    concepto: z.string().min(2).max(200), fecha: Fecha, base: Euros.describe('Importe sin IVA'), iva_pct: Iva.optional(), sin_iva: z.boolean().optional(), categoria: z.string().min(2).max(60),
    evento_id: z.string().optional(), proveedor: z.string().max(120).optional(), pagado: z.boolean().optional().describe('true si ya está pagado'), fecha_cobro: Fecha.optional().describe('Día en que se cobra: si es futuro, queda pendiente y ese día sale solo de la cuenta'), a_quien: z.enum(['empresa', 'autonomo']).optional().describe('Quién emite la factura'), retencion_pct: z.number().min(0).max(50).optional().describe('Solo autónomos: % de retención sobre la base (7 si no se indica)'), metodo: Metodo.optional(), cuenta: z.string().optional(), socio: z.string().optional(), notas: z.string().max(1000).optional(),
  }, async (a, c, d) => {
    if (!a.sin_iva && a.iva_pct === undefined) throw new Error('Indica iva_pct (0, 4, 10, 21) o sin_iva=true.');
    const pct = a.sin_iva ? 0 : a.iva_pct, imp = desglose(a.base, pct), cuenta = await cuentaValida(d, a.cuenta), socio = await socioValido(d, a.socio), now = new Date().toISOString();
    const extra = elegirProveedor(a.a_quien, a.retencion_pct);
    const pago = aplicarDiaDeCobro({ estadoPago: a.pagado ? 'pagado' as const : 'pendiente' as const, fechaPago: a.fecha_cobro ?? (a.pagado ? a.fecha : undefined) }, c.hoy);
    if (a.evento_id) {
      const i = await evento(d, a.evento_id);
      const g: GastoEvento = { ...extra, id: uid(), ingresoId: i.id, area: 'montada', fecha: a.fecha, concepto: a.concepto.trim(), categoria: a.categoria.trim(), importe: imp.total, baseImponible: imp.base, porcentajeIVA: pct, importeIVA: imp.iva, totalConIva: imp.total,
        sinIva: !!a.sin_iva, facturaRecibida: !a.sin_iva, estadoPago: pago.estadoPago, fechaPago: pago.fechaPago, proveedor: a.proveedor, metodoPago: a.metodo, cuentaId: cuenta, socioId: socio, observaciones: a.notas, tipo: 'variable', createdAt: now };
      return escribir(c, 'create_expense', a, { entidad: 'gasto_evento', entidadId: g.id, despues: gastoEventoOut(g) }, async () => { await guardar('gastos_evento', toDbGastoEvento(g)); return { creado: true, gasto: gastoEventoOut(g) }; });
    }
    const g: Gasto = { ...extra, id: uid(), area: 'montada', lineaNegocio: 'montada_sound', fecha: a.fecha, concepto: a.concepto.trim(), categoria: a.categoria.trim(), tipo: 'variable', proveedor: a.proveedor, baseImponible: imp.base, porcentajeIVA: pct, importeIVA: imp.iva, total: imp.total,
      metodoPago: (a.metodo ?? 'transferencia') as PaymentMethod, estadoPago: pago.estadoPago, fechaPago: pago.fechaPago, facturaRecibida: !a.sin_iva, deducible: !a.sin_iva && pct > 0, observaciones: a.notas, cuentaId: cuenta, socioId: socio, createdAt: now };
    return escribir(c, 'create_expense', a, { entidad: 'gasto', entidadId: g.id, despues: gastoGeneralOut(g) }, async () => { await guardar('gastos', toDbGasto(g)); return { creado: true, gasto: gastoGeneralOut(g) }; });
  });

  const buscarGasto = async (d: Datos, id: string) => {
    const g = (await d.gastos()).find((x) => x.id === id); if (g) return { tipo: 'general' as const, g };
    const ge = (await d.gastosEvento()).find((x) => x.id === id); if (ge) return { tipo: 'evento' as const, g: ge };
    throw new Error('Gasto no encontrado en La Montada.');
  };
  reg('mark_expense_paid', 'Marca un gasto (general o de evento) como pagado, con fecha, método y cuenta.', { id: z.string(), fecha: Fecha, metodo: Metodo.optional(), cuenta: z.string().optional() }, async (a, c, d) => {
    const x = await buscarGasto(d, a.id), cuenta = await cuentaValida(d, a.cuenta);
    if (x.g.estadoPago === 'pagado') return ok({ ya_pagado: true });
    if (x.tipo === 'general') { const n: Gasto = { ...x.g, estadoPago: 'pagado', fechaPago: a.fecha, metodoPago: (a.metodo ?? x.g.metodoPago) as PaymentMethod, cuentaId: cuenta ?? x.g.cuentaId };
      return escribir(c, 'mark_expense_paid', a, { entidad: 'gasto', entidadId: n.id, antes: { estado_pago: 'pendiente' }, despues: { estado_pago: 'pagado', fecha: a.fecha } }, async () => { await guardar('gastos', toDbGasto(n), n.id); return { pagado: true, gasto: gastoGeneralOut(n) }; }); }
    const n: GastoEvento = { ...x.g, estadoPago: 'pagado', fechaPago: a.fecha, metodoPago: (a.metodo ?? x.g.metodoPago) as PaymentMethod | undefined, cuentaId: cuenta ?? x.g.cuentaId };
    return escribir(c, 'mark_expense_paid', a, { entidad: 'gasto_evento', entidadId: n.id, antes: { estado_pago: 'pendiente' }, despues: { estado_pago: 'pagado', fecha: a.fecha } }, async () => { await guardar('gastos_evento', toDbGastoEvento(n), n.id); return { pagado: true, gasto: gastoEventoOut(n) }; });
  });

  reg('set_expense_partner', 'Marca a qué socio se le pagó un gasto por trabajar (o lo quita con socio vacío). Así cuenta en «lo que ha cobrado cada socio por trabajar».', { id: z.string(), socio: z.string().describe('Nombre o id del socio; vacío para quitarlo') }, async (a, c, d) => {
    const x = await buscarGasto(d, a.id), socio = a.socio ? await socioValido(d, a.socio) : undefined;
    const tabla = x.tipo === 'general' ? 'gastos' : 'gastos_evento';
    return escribir(c, 'set_expense_partner', a, { entidad: x.tipo === 'general' ? 'gasto' : 'gasto_evento', entidadId: a.id, antes: { socio_id: x.g.socioId ?? null }, despues: { socio_id: socio ?? null } },
      async () => { await guardar(tabla, { socio_id: socio ?? null }, a.id); return { actualizado: true, socio_id: socio ?? null }; });
  });

  // ── Facturas ───────────────────────────────────────────────────────────────
  reg('create_invoice_draft', 'Crea una factura en BORRADOR (sin número). El número y la emisión se confirman en la app, para no romper la numeración. Importe SIN IVA.', {
    cliente: z.string().min(1).max(200), concepto: z.string().min(2).max(500), fecha: Fecha, base: Euros, iva_pct: Iva, evento_id: z.string().optional(), notas: z.string().max(1000).optional(),
  }, async (a, c, d) => {
    if (a.evento_id) await evento(d, a.evento_id);
    const imp = desglose(a.base, a.iva_pct);
    const f: Factura = { id: uid(), area: 'montada', tipo: 'emitida', numero: '', cliente: a.cliente.trim(), concepto: a.concepto.trim(), lineaNegocio: 'montada_sound', baseImponible: imp.base, porcentajeIVA: a.iva_pct, importeIVA: imp.iva, retencion: 0, total: imp.total,
      fecha: a.fecha, pagada: false, ivaDeducible: false, ingresoId: a.evento_id, notas: a.notas, estado: 'borrador' } as Factura;
    return escribir(c, 'create_invoice_draft', a, { entidad: 'factura', entidadId: f.id, despues: { cliente: f.cliente, concepto: f.concepto, ...importe(f.baseImponible, f.importeIVA, f.total), estado: 'borrador' } },
      async () => { await guardar('facturas', toDbFactura(f)); return { borrador_creado: true, id: f.id, aviso: 'Revísala y emítela desde Facturas en la app.' }; });
  });

  reg('link_invoice_to_event', 'Vincula una factura emitida con uno o varios eventos (una factura puede cubrir varios eventos).', { factura_id: z.string(), evento_ids: z.array(z.string()).min(1).max(20) }, async (a, c, d) => {
    if (!(await d.facturas()).some((f) => f.id === a.factura_id)) throw new Error('Factura no encontrada.');
    for (const id of a.evento_ids) await evento(d, id);
    const ya = new Set((await d.enlaces()).filter((e) => e.factura_id === a.factura_id).map((e) => e.ingreso_id));
    const nuevos = a.evento_ids.filter((id: string) => !ya.has(id));
    if (!nuevos.length) return ok({ ya_vinculada: true });
    return escribir(c, 'link_invoice_to_event', a, { entidad: 'factura', entidadId: a.factura_id, antes: [...ya], despues: [...ya, ...nuevos] }, async () => {
      for (const ingreso_id of nuevos) await c.acceso.insertar('factura_eventos', { factura_id: a.factura_id, ingreso_id }); return { vinculados: nuevos };
    });
  });

  reg('link_invoice_to_capital', 'Marca que una aportación de capital de un socio se pagó con una factura: esa factura deja de contar como venta (su IVA sigue contando).', { movimiento_id: z.string(), factura_id: z.string() }, async (a, c, d) => {
    const m = (await d.movimientos()).find((x) => x.id === a.movimiento_id); if (!m) throw new Error('Movimiento de socio no encontrado.');
    if (!(await d.facturas()).some((f) => f.id === a.factura_id)) throw new Error('Factura no encontrada.');
    return escribir(c, 'link_invoice_to_capital', a, { entidad: 'movimiento_socio', entidadId: m.id, antes: { factura_id: m.facturaId ?? null }, despues: { factura_id: a.factura_id } }, async () => { await guardar('movimientos_socios', { factura_id: a.factura_id }, m.id); return { vinculado: true }; });
  });

  // ── Presupuestos, CRM y clientes ───────────────────────────────────────────
  reg('create_budget', 'Crea un presupuesto en borrador. Conceptos con precio SIN IVA por unidad.', {
    titulo: z.string().min(2).max(200), cliente: z.string().min(1).max(200), fecha_evento: Fecha.optional(), iva_pct: Iva.optional(), notas: z.string().max(3000).optional(), solicitud: z.string().max(3000).optional(),
    conceptos: z.array(z.object({ descripcion: z.string().min(1).max(300), detalle: z.string().max(1000).optional(), cantidad: z.number().positive().max(10000), precio: Euros.nullable() })).min(1).max(100),
  }, async (a, c) => {
    const p = { ...nuevoPresupuesto(), titulo: a.titulo.trim(), cliente: a.cliente.trim(), fechaEvento: a.fecha_evento ?? '', iva: a.iva_pct ?? 21, notas: a.notas ?? '', solicitud: a.solicitud ?? '',
      conceptos: a.conceptos.map((k: { descripcion: string; detalle?: string; cantidad: number; precio: number | null }) => ({ id: uid(), descripcion: k.descripcion, detalle: k.detalle, cantidad: k.cantidad, precio: k.precio })) };
    const err = validarPresupuesto(p); if (err) throw new Error(err);
    return escribir(c, 'create_budget', a, { entidad: 'presupuesto', despues: { titulo: p.titulo, cliente: p.cliente, ...totalesPresupuesto(p) } }, async () => {
      const data = await c.acceso.insertar('presupuestos', { linea_negocio: 'montada_sound', contenido: p }, 'id,numero');
      return { creado: true, id: data.id, numero: data.numero, totales: totalesPresupuesto(p) };
    });
  });

  // CRM: el Historial y las respuestas nunca llevan datos personales del lead.
  const PERSONALES = ['nombre', 'email', 'telefono', 'nif', 'direccion', 'notas', 'motivo'];
  const sinPersonales = (x: Record<string, unknown>) => { const p = Object.keys(x).filter((k) => PERSONALES.includes(k) && x[k]); return { ...Object.fromEntries(Object.entries(x).filter(([k]) => !PERSONALES.includes(k))), ...(p.length && { datos_personales_cambiados: p }) }; };
  const CamposLead = {
    canal_otro: z.string().max(60).optional().describe('Solo si el canal es «Otro»'), recomendado_por: z.string().max(120).optional().describe('¿Quién recomendó?'),
    tipo_evento: z.enum(['alquiler', 'boda', 'corporativo', 'privado', 'otro']).optional(), fecha_evento: Fecha.optional(), zona: z.string().max(120).optional(), invitados: z.number().int().min(0).max(100_000).optional(), presupuesto: Euros.optional().describe('Presupuesto enviado'), notas: z.string().max(2000).optional(),
  };
  const aColumnas = (a: any): Partial<Lead> => ({ ...(a.canal !== undefined && { canal: a.canal }), ...(a.canal_otro !== undefined && { canal_otro: a.canal_otro.trim() }), ...(a.recomendado_por !== undefined && { recomendado_por: a.recomendado_por.trim() }), ...(a.servicios !== undefined && { servicios_ofrecidos: [...new Set(a.servicios as string[])] }), ...(a.tipo_evento !== undefined && { servicio: a.tipo_evento }), ...(a.fecha_evento !== undefined && { fecha_evento: a.fecha_evento }), ...(a.zona !== undefined && { zona: a.zona }), ...(a.invitados !== undefined && { invitados: a.invitados }), ...(a.presupuesto !== undefined && { presupuesto_importe: a.presupuesto }), ...(a.notas !== undefined && { notas: a.notas }), ...(a.atiende !== undefined && { contacto: a.atiende }) });
  const buscarLead = async (d: Datos, id: string) => { const l = (await d.leads()).find((x) => x.id === id || String(x.numero) === id.replace(/^(lead\s*)?#/i, '')); if (!l) throw new Error('Lead no encontrado.'); if (l.anonimizado_en) throw new Error('Este lead ya es anónimo: no se puede cambiar.'); return l; };
  const cambiarLead = (c: Contexto, h: string, a: any, l: Lead, cambio: Partial<Lead>) => { if (!Object.keys(cambio).length) throw new Error('No has indicado ningún cambio.');
    const antes = Object.fromEntries(Object.keys(cambio).filter((k) => !PERSONALES.includes(k)).map((k) => [k, l[k as keyof Lead] ?? null]));
    return escribir(c, h, a, { entidad: 'lead', entidadId: l.id, antes, despues: { lead: `Lead #${l.numero}`, ...sinPersonales(cambio) } }, async () => { await guardar('sound_leads', cambio, l.id); return { actualizado: true, ...leadOut({ ...l, ...cambio }, c.hoy) }; }); };
  const IdLead = z.string().min(1).describe('id del lead o su número (123)');

  reg('create_lead', 'Apunta un contacto nuevo en el CRM (lead). Son obligatorios quién atiende, el canal y qué pide. Si el email o el teléfono son de un lead Cerrado, se reabre ese lead (vuelve a Pendiente) en vez de crear otro.', {
    nombre: z.string().min(1).max(200), atiende: z.enum(PERSONAS_CRM), canal: z.enum(CANALES), servicios: z.array(z.enum(SERVICIOS_PEDIDOS)).min(1).describe('Qué pide el cliente'), fecha: Fecha.optional(), hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().describe('Hora de entrada HH:MM'), email: z.string().email().optional(), telefono: z.string().max(40).optional(), ...CamposLead,
  }, async (a, c, d) => {
    const l: Lead = { id: crypto.randomUUID(), nombre: a.nombre.trim(), email: a.email ?? '', telefono: a.telefono ?? '', contacto: '', nif: '', direccion: '', canal: '', servicio: 'otro', estado: 'pendiente', motivo: '', notas: '', fecha: a.fecha ?? c.hoy, hora_entrada: a.hora ?? null, cierre: null, ...aColumnas(a) };
    const mal = errorDeLead(l); if (mal) throw new Error(mal);
    const previo = cerradoDelContacto(await d.leads(), l);
    if (previo) return cambiarLead(c, 'reopen_lead', a, previo, reabrir(c.hoy));
    return escribir(c, 'create_lead', a, { entidad: 'lead', entidadId: l.id, despues: sinPersonales(l as unknown as Record<string, unknown>) }, async () => { const r = await c.acceso.insertar('sound_leads', l as unknown as Record<string, unknown>, 'id,numero'); return { creado: true, ...leadOut({ ...l, numero: r.numero as number }, c.hoy) }; });
  });
  reg('update_lead', 'Cambia los datos o el estado de un lead. Para marcarlo como perdido (no_convertido) hay que indicar motivo_perdida. «cerrado» = cerrado sin saber el resultado (sin motivo; nota opcional): no avisa, no cuenta como perdido ni convertido y sus datos personales se borran a los 30 días. estado «pendiente» reabre un lead cerrado o perdido.', {
    id: IdLead, estado: z.enum(['pendiente', 'convertido', 'no_convertido', 'cerrado']).optional(), nota: z.string().max(300).optional().describe('Nota opcional al cerrar (estado cerrado)'), motivo_perdida: z.enum(Object.keys(MOTIVOS) as [MotivoPerdida, ...MotivoPerdida[]]).optional().describe(Object.entries(MOTIVOS).map(([k, v]) => `${k} = ${v}`).join('; ')), motivo_texto: z.string().max(300).optional().describe('Obligatorio si el motivo es «otro»'),
    atiende: z.enum(PERSONAS_CRM).optional(), canal: z.enum(CANALES).optional(), servicios: z.array(z.enum(SERVICIOS_PEDIDOS)).min(1).optional(), precio_acordado: Euros.optional(), ...CamposLead,
  }, async (a, c, d) => {
    const l = await buscarLead(d, a.id), estado = a.estado ?? l.estado;
    if (a.motivo_perdida && estado !== 'no_convertido') throw new Error('El motivo de pérdida solo se pone al marcarlo como perdido.');
    if (a.nota !== undefined && estado !== 'cerrado') throw new Error('La nota solo se pone al cerrarlo (estado cerrado).');
    const motivo = a.motivo_perdida ?? l.motivo_perdida, texto = a.motivo_texto ?? l.motivo;
    if (estado === 'no_convertido' && (a.estado || a.motivo_perdida)) { const mal = errorDePerdida(motivo, texto); if (mal) throw new Error(mal); }
    if (a.canal === 'Otro' && !(a.canal_otro ?? l.canal_otro)?.trim()) throw new Error('Escribe cuál es el canal.');
    return cambiarLead(c, 'update_lead', a, l, { ...aColumnas(a), ...(a.precio_acordado !== undefined && { precio_acordado: a.precio_acordado }),
      ...(estado === 'no_convertido' && { ...(a.motivo_perdida && { motivo_perdida: a.motivo_perdida }), ...(a.motivo_texto !== undefined && { motivo: a.motivo_texto }) }),
      ...(estado === 'cerrado' && a.nota !== undefined && { motivo: a.nota.trim() }),
      ...(a.estado && a.estado !== l.estado && (a.estado === 'pendiente' ? reabrir(c.hoy) : a.estado === 'cerrado' ? cerrar(c.hoy, a.nota) : { estado: a.estado, cierre: c.hoy, ...(a.estado === 'convertido' && { motivo: '', motivo_perdida: null }) })) });
  });
  reg('close_leads', 'Cierra varios leads pendientes de golpe (Cerrado = sin saber el resultado). Indica ids, o dias_sin_actividad para cerrar todos los pendientes con esos días o más sin actividad (por defecto 60). Usa primero dry_run=true para enseñar la lista y pedir confirmación.', {
    ids: z.array(IdLead).min(1).max(500).optional(), dias_sin_actividad: z.number().int().min(1).max(3650).optional(), nota: z.string().max(300).optional(),
  }, async (a, c, d) => {
    const ls = await d.leads();
    const elegidos = a.ids ? a.ids.map((id: string) => { const l = ls.find((x) => x.id === id || String(x.numero) === id.replace(/^(lead\s*)?#/i, '')); if (!l) throw new Error(`Lead ${id} no encontrado.`); if (l.estado !== 'pendiente' || l.anonimizado_en) throw new Error(`Lead #${l.numero} no está pendiente.`); return l; }) : paraCerrar(ls, c.hoy, a.dias_sin_actividad ?? DIAS_CIERRE);
    if (!elegidos.length) throw new Error('No hay leads pendientes que cerrar con ese criterio.');
    const lista = elegidos.map((l: Lead) => ({ id: l.id, lead: `Lead #${l.numero}`, atiende: l.contacto || null, entrada: l.fecha, dias_sin_actividad: diasSinEscribir(l, c.hoy) }));
    return escribir(c, 'close_leads', a, { entidad: 'lead', entidadId: elegidos.map((l: Lead) => l.id).join(','), antes: { estado: 'pendiente' }, despues: { estado: 'cerrado', leads: lista.map((x: { lead: string }) => x.lead), ...(a.nota && { con_nota: true }) } }, async () => {
      for (const l of elegidos) await guardar('sound_leads', cerrar(c.hoy, a.nota), l.id);
      return { cerrados: lista.length, leads: lista };
    });
  });
  reg('register_incoming_message', 'Ha llegado un correo o mensaje nuevo de un contacto: busca su lead (por id, número, email o teléfono) y, si estaba Cerrado, lo reabre a Pendiente. Si no hay lead, indícalo para crear uno con create_lead.', {
    id: IdLead.optional(), email: z.string().email().optional(), telefono: z.string().max(40).optional(),
  }, async (a, c, d) => {
    if (!a.id && !a.email && !a.telefono) throw new Error('Indica el lead o el email o teléfono del contacto.');
    const ls = await d.leads();
    const l = a.id ? await buscarLead(d, a.id) : cerradoDelContacto(ls, a);
    if (!l) { const abierto = ls.find((x) => !x.anonimizado_en && x.estado !== 'cerrado' && ((a.email && (x.email ?? '').toLowerCase() === a.email.toLowerCase()) || (a.telefono && (x.telefono ?? '').replace(/\D/g, '').endsWith(a.telefono.replace(/\D/g, '').slice(-9)))));
      return ok(abierto ? { reabierto: false, lead: leadOut(abierto, c.hoy), aviso: 'El lead no estaba cerrado: no cambia nada.' } : { reabierto: false, aviso: 'No hay ningún lead de ese contacto: créalo con create_lead.' }); }
    if (l.estado !== 'cerrado') return ok({ reabierto: false, lead: leadOut(l, c.hoy), aviso: 'El lead no estaba cerrado: no cambia nada.' });
    return cambiarLead(c, 'reopen_lead', a, l, reabrir(c.hoy));
  });
  reg('log_lead_contact', 'Botón «Escrito hoy»: apunta que hoy se ha escrito a un lead pendiente y reinicia los 7 días del aviso.', { id: IdLead }, async (a, c, d) => {
    const l = await buscarLead(d, a.id); if (l.estado !== 'pendiente') throw new Error('Ese lead ya está cerrado.');
    return cambiarLead(c, 'log_lead_contact', a, l, escritoHoy(l, c.hoy, new Date().toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })));
  });
  reg('mark_contacted', 'Botón «Contactado hoy»: apunta que hoy se ha contactado con un lead pendiente por llamada, WhatsApp, email o Bodas.net. Guarda la fecha del último contacto y reinicia los avisos.', { id: IdLead, via: z.enum(['llamada', 'whatsapp', 'email', 'bodasnet']) }, async (a, c, d) => {
    const l = await buscarLead(d, a.id); if (l.estado !== 'pendiente') throw new Error('Ese lead no está pendiente.');
    const r = await cambiarLead(c, 'mark_contacted', a, l, escritoHoy(l, c.hoy, new Date().toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })));
    if (!a.dry_run) await c.acceso.insertar('crm_actividades', { lead_id: l.id, tipo: 'contactado', canal: a.via, texto: `Contactado por ${({ llamada: 'llamada', whatsapp: 'WhatsApp', email: 'email', bodasnet: 'Bodas.net' } as Record<string, string>)[a.via]} (vía Claude)` }).catch(() => undefined);
    return r;
  });
  reg('set_lead_followup', 'Respuesta al aviso de 7 días: «Sigue en conversación» (conversacion), «Presupuesto enviado» (presupuesto) o «Reunión / visita» (reunion). Conversación y presupuesto vuelven a contar 7 días. Para convertido, perdido o cerrado usa update_lead.', { id: IdLead, seguimiento: z.enum(['conversacion', 'presupuesto', 'reunion']) }, async (a, c, d) => {
    const l = await buscarLead(d, a.id); if (l.estado !== 'pendiente') throw new Error('Ese lead no está pendiente.');
    return cambiarLead(c, 'set_lead_followup', a, l, marcarEtapa(a.seguimiento, c.hoy));
  });
  reg('approve_lead', 'Modo revisión: aprueba sin cambios un lead creado desde un correo («Aprobar»). Desde ese momento ya avisa a su responsable.', { id: IdLead }, async (a, c, d) => {
    const l = await buscarLead(d, a.id); if (!l.en_revision) throw new Error('Ese lead no está pendiente de revisar.');
    return cambiarLead(c, 'approve_lead', a, l, { en_revision: false, aprobado_sin_cambios: true });
  });
  reg('correct_lead', 'Modo revisión: corrige los datos de un lead creado desde un correo y lo aprueba («Corregir»). Cuenta como aprobado con cambios. Indica solo lo que cambia.', {
    id: IdLead, atiende: z.enum(PERSONAS_CRM).optional(), canal: z.enum(CANALES).optional(), servicios: z.array(z.enum(SERVICIOS_PEDIDOS)).min(1).optional(), ...CamposLead,
  }, async (a, c, d) => {
    const l = await buscarLead(d, a.id); if (!l.en_revision) throw new Error('Ese lead no está pendiente de revisar: usa update_lead.');
    const cambio = aColumnas(a); if (!Object.keys(cambio).length) throw new Error('Indica qué hay que corregir (o usa approve_lead si está bien).');
    return cambiarLead(c, 'correct_lead', a, l, { ...cambio, en_revision: false, aprobado_sin_cambios: false, revisar: [] });
  });
  reg('create_client', 'Crea un cliente en la Base de datos de La Montada.', { nombre: z.string().min(1).max(200) }, async (a, c) =>
    escribir(c, 'create_client', a, { entidad: 'cliente', despues: { nombre: a.nombre } }, async () => { const id = await c.acceso.crearCliente(a.nombre); return { creado: true, id, aviso: 'Completa sus datos en Base de datos.' }; }));

  // ── Caja y socios ──────────────────────────────────────────────────────────
  reg('add_cash_balance', 'Apunta el saldo real de una cuenta (Revolut, Papel, Revolut Casino, CaixaBank…) en una fecha. Es una foto del saldo, no un movimiento.', { cuenta: z.string(), fecha: Fecha, importe: z.number().finite().min(-1_000_000).max(10_000_000), nota: z.string().max(300).optional() }, async (a, c, d) => {
    const cuentas = await d.cuentas(), id = await cuentaValida(d, a.cuenta) as string, e = { cuentaId: id, fecha: a.fecha, importe: a.importe, nota: a.nota ?? '' };
    const err = validarSaldo(e, cuentas, c.hoy); if (err) throw new Error(err);
    return escribir(c, 'add_cash_balance', a, { entidad: 'saldo_caja', despues: { cuenta: cuentas.find((x) => x.id === id)?.nombre, fecha: a.fecha, importe: r2(a.importe) } }, async () => {
      const data = await c.acceso.insertar('saldos_caja', toDbSaldo(e) as Record<string, unknown>, 'id'); return { apuntado: true, id: data.id };
    });
  });

  reg('register_partner_movement', 'Apunta un movimiento de un socio: reparto de beneficio cobrado, aportación o devolución de capital, adelanto o ajuste. sin_efecto_caja=true si no movió dinero (p. ej. deuda compensada).', {
    socio: z.string(), tipo: z.enum(['reparto_beneficio_cobrado', 'aportacion_personal', 'reintegro_aportacion', 'adelanto_socio', 'devolucion_adelanto', 'beneficio_reinvertido', 'ajuste']), importe: Euros, fecha: Fecha, concepto: z.string().min(2).max(200),
    cuenta: z.string().optional(), sin_efecto_caja: z.boolean().optional(), nota: z.string().max(1000).optional(),
  }, async (a, c, d) => {
    if (a.importe <= 0) throw new Error('El importe tiene que ser mayor que 0.');
    const m: MovimientoSocio = { id: uid(), socioId: (await socioValido(d, a.socio)) as string, fecha: a.fecha, tipo: a.tipo, cantidad: r2(a.importe), concepto: a.concepto.trim(), cuentaId: await cuentaValida(d, a.cuenta), sinEfectoCaja: !!a.sin_efecto_caja, observaciones: a.nota, createdAt: new Date().toISOString() };
    return escribir(c, 'register_partner_movement', a, { entidad: 'movimiento_socio', entidadId: m.id, despues: { socio: a.socio, tipo: m.tipo, importe: m.cantidad, fecha: m.fecha, sin_efecto_caja: m.sinEfectoCaja } }, async () => { await guardar('movimientos_socios', toDbMovimientoSocio(m)); return { apuntado: true, id: m.id }; });
  });

  // ── Inventario ─────────────────────────────────────────────────────────────
  reg('add_inventory_item', 'Da de alta equipo en Inversiones de La Montada. Precio SIN IVA por unidad.', {
    nombre: z.string().min(2).max(200), categoria: z.string().min(2).max(80), cantidad: z.number().int().min(1).max(10000), precio_unidad: Euros.describe('Sin IVA, por unidad'), iva_pct: Iva, fecha_compra: Fecha,
    proveedor: z.string().max(120).optional(), vida_util_anos: z.number().int().min(1).max(50).optional(), metodo: Metodo.optional(), notas: z.string().max(1000).optional(),
  }, async (a, c) => {
    const imp = desglose(a.precio_unidad, a.iva_pct);
    const e: Equipo = { id: uid(), area: 'montada', nombre: a.nombre.trim(), categoria: a.categoria.trim(), baseImponible: imp.base, porcentajeIVA: a.iva_pct, importeIVA: imp.iva, total: imp.total, fechaCompra: a.fecha_compra, proveedor: a.proveedor, facturaRecibida: true,
      formaPago: (a.metodo ?? 'transferencia') as PaymentMethod, financiado: false, vidaUtil: a.vida_util_anos ?? 10, comprador: 'La Montada', propietario: 'La Montada', observaciones: a.notas, cantidad: a.cantidad, createdAt: new Date().toISOString() };
    return escribir(c, 'add_inventory_item', a, { entidad: 'equipo', entidadId: e.id, despues: { nombre: e.nombre, cantidad: e.cantidad, total_sin_iva: r2(imp.base * a.cantidad) } }, async () => { await guardar('equipo', toDbEquipo(e)); return { creado: true, id: e.id }; });
  });
  reg('update_inventory_item', 'Cambia la cantidad, vida útil, categoría o notas de un equipo de La Montada.', { id: z.string(), cantidad: z.number().int().min(1).max(10000).optional(), vida_util_anos: z.number().int().min(1).max(50).optional(), categoria: z.string().min(2).max(80).optional(), notas: z.string().max(1000).optional() }, async (a, c, d) => {
    const e = (await d.equipo()).find((x) => x.id === a.id); if (!e) throw new Error('Equipo no encontrado en La Montada.');
    const cambio = { ...(a.cantidad && { cantidad: a.cantidad }), ...(a.vida_util_anos && { vida_util: a.vida_util_anos }), ...(a.categoria && { categoria: a.categoria.trim() }), ...(a.notas !== undefined && { observaciones: a.notas }) };
    return escribir(c, 'update_inventory_item', a, { entidad: 'equipo', entidadId: e.id, antes: { cantidad: e.cantidad, vida_util: e.vidaUtil, categoria: e.categoria, observaciones: e.observaciones ?? null }, despues: cambio }, async () => { await guardar('equipo', cambio, e.id); return { actualizado: true }; });
  });

  // ── Avisos y lo que no existe en la app ────────────────────────────────────
  reg('dismiss_alert', 'Descarta un aviso (por su id de list_alerts) para que deje de salir en el conector.', { aviso_id: z.string().min(3).max(200) }, async (a, c) =>
    escribir(c, 'dismiss_alert', a, { entidad: 'aviso', entidadId: a.aviso_id, despues: { descartado: true } }, async () => { await c.acceso.descartar(a.aviso_id); return { descartado: true }; }));
  reg('complete_task', 'Marca una tarea como hecha.', { id: z.string() }, async () => noDisponible('la app todavía no tiene tareas.'));
  reg('create_contract_draft', 'Borrador de contrato.', { plantilla: z.string(), cliente: z.string() }, async () => noDisponible('los contratos se rellenan en la app (Contratos), con su plantilla y plazos; desde aquí todavía no.'));
  reg('create_budget_pdf', 'PDF de un presupuesto.', { id: z.string() }, async () => noDisponible('el PDF se genera en el navegador desde Presupuestos → Descargar PDF.'));
  reg('upload_attachment', 'Adjuntar un documento.', { tipo: z.string(), id: z.string(), nombre: z.string() }, async () => noDisponible('los documentos se suben desde la app; el conector no recibe archivos todavía.'));
}
