// Herramientas de escritura del conector MCP. Reglas comunes:
// - nunca borran nada; - «dry_run» enseña lo que harían sin guardar;
// - «idempotency_key» evita duplicados si Claude repite la llamada;
// - todo queda en el Historial (tabla mcp_auditoria) con el antes y el después;
// - importes validados (≥ 0, 2 decimales) e IVA solo 0, 4, 10 o 21 %.
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Datos, escribir, ok, fallo, noDisponible, r2, importe, type Contexto, type Respuesta } from './datos';
import { toDbIngreso, toDbGasto, toDbGastoEvento, toDbMovimientoSocio, toDbEquipo, toDbFactura } from '../../src/lib/dbMap';
import { cobradoDe, estadoPagoDesdeCobrado } from '../../src/lib/contabilidad';
import { faltasDetalladas } from '../../src/lib/cierreEvento';
import { validarSaldo, toDbSaldo } from '../../src/lib/caja';
import { nuevoPresupuesto, validarPresupuesto, totalesPresupuesto } from '../../src/lib/presupuestos';
import { eventoResumen, gastoEventoOut, gastoGeneralOut } from './lectura';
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

export function registrarEscritura(server: McpServer, ctx: () => Contexto) {
  const reg = (name: string, description: string, inputSchema: Record<string, z.ZodTypeAny>, fn: (a: any, c: Contexto, d: Datos) => Promise<Respuesta>) =>
    server.registerTool(name, { description, inputSchema: { ...inputSchema, ...Comunes }, annotations: { readOnlyHint: false, destructiveHint: false } }, async (a: any) => {
      const c = ctx();
      try { return await fn(a, c, new Datos(c.db)); } catch (e) { return fallo(e instanceof Error ? e.message : String(e)); }
    });
  const guardar = async (tabla: string, fila: object, id?: string) => {
    const q = id ? ctx().db.from(tabla).update(fila).eq('id', id) : ctx().db.from(tabla).insert(fila);
    const { error } = await q; if (error) throw new Error(`No se pudo guardar (${tabla}): ${error.message}`);
  };
  const evento = async (d: Datos, id: string) => { const i = (await d.ingresos()).find((x) => x.id === id); if (!i) throw new Error('Evento no encontrado en La Montada o sin permiso.'); return i; };
  const cuentaValida = async (d: Datos, cuenta?: string) => { if (!cuenta) return undefined; const cs = await d.cuentas(); const x = cs.find((k) => k.id === cuenta || k.nombre.toLowerCase() === cuenta.toLowerCase()); if (!x) throw new Error(`Cuenta «${cuenta}» no encontrada. Cuentas: ${cs.map((k) => k.nombre).join(', ')}`); return x.id; };
  const socioValido = async (d: Datos, socio?: string) => { if (!socio) return undefined; const ss = await d.socios(); const x = ss.find((s) => s.id === socio || s.nombre.toLowerCase() === socio.toLowerCase()); if (!x) throw new Error(`Socio «${socio}» no encontrado. Socios: ${ss.map((s) => s.nombre).join(', ')}`); return x.id; };

  // ── Eventos ────────────────────────────────────────────────────────────────
  reg('create_event', 'Crea un evento de La Montada. El importe se da SIN IVA (base) y se calcula el IVA. La sublínea sale del tipo: Casino → Casino, Instalación → Instalaciones, el resto → Audiovisual.', {
    concepto: z.string().min(2).max(200), cliente: z.string().min(1).max(200), fecha: Fecha.describe('Fecha del evento'), tipo: z.string().min(2).max(60).describe('Boda, Evento, Casino, Instalación, Alquiler…'),
    base: Euros.describe('Importe sin IVA'), iva_pct: Iva, empresa: z.boolean().optional().describe('true si el cliente es empresa'), notas: z.string().max(2000).optional(), responsable: z.string().optional().describe('Socio que lleva el evento'),
  }, async (a, c, d) => {
    const imp = desglose(a.base, a.iva_pct);
    const i: Ingreso = { id: uid(), area: 'montada', lineaNegocio: 'montada_sound', concepto: a.concepto.trim(), cliente: a.cliente.trim(), empresa: !!a.empresa, tipoEvento: a.tipo.trim(), fechaEvento: a.fecha,
      baseImponible: imp.base, porcentajeIVA: a.iva_pct, importeIVA: imp.iva, total: imp.total, metodoPago: 'transferencia', estadoPago: 'pendiente', pagosRecibidos: 0, facturaEmitida: false, notas: a.notas, createdAt: new Date().toISOString(),
      estadoCierre: 'abierto', responsableSocioId: await socioValido(d, a.responsable) };
    return escribir(c, 'create_event', a, { entidad: 'evento', entidadId: i.id, despues: eventoResumen(i) }, async () => { await guardar('ingresos', toDbIngreso(i)); return { creado: true, evento: eventoResumen(i) }; });
  });

  reg('update_event', 'Cambia datos de un evento (concepto, cliente, fecha, tipo, importe sin IVA, IVA, notas, responsable). No toca los cobros.', {
    id: z.string(), concepto: z.string().min(2).max(200).optional(), cliente: z.string().min(1).max(200).optional(), fecha: Fecha.optional(), tipo: z.string().min(2).max(60).optional(),
    base: Euros.optional(), iva_pct: Iva.optional(), notas: z.string().max(2000).optional(), responsable: z.string().optional(),
  }, async (a, c, d) => {
    const i = await evento(d, a.id);
    if (i.estadoCierre === 'cerrado') throw new Error('El evento está cerrado: reábrelo en la app antes de cambiarlo.');
    const pct = a.iva_pct ?? i.porcentajeIVA, imp = a.base !== undefined || a.iva_pct !== undefined ? desglose(a.base ?? i.baseImponible, pct) : null;
    const n: Ingreso = { ...i, ...(a.concepto && { concepto: a.concepto.trim() }), ...(a.cliente && { cliente: a.cliente.trim() }), ...(a.fecha && { fechaEvento: a.fecha }), ...(a.tipo && { tipoEvento: a.tipo.trim() }),
      ...(a.notas !== undefined && { notas: a.notas }), ...(imp && { baseImponible: imp.base, porcentajeIVA: pct, importeIVA: imp.iva, total: imp.total }), ...(a.responsable !== undefined && { responsableSocioId: await socioValido(d, a.responsable) }) };
    if (imp) n.estadoPago = estadoPagoDesdeCobrado(n.total, cobradoDe({ ...n, estadoPago: i.estadoPago === 'pagado' ? 'parcial' : i.estadoPago, pagosRecibidos: i.estadoPago === 'pagado' && !i.tieneReserva ? i.total : i.pagosRecibidos }));
    return escribir(c, 'update_event', a, { entidad: 'evento', entidadId: i.id, antes: eventoResumen(i), despues: eventoResumen(n) }, async () => { await guardar('ingresos', toDbIngreso(n), i.id); return { actualizado: true, evento: eventoResumen(n) }; });
  });

  reg('register_payment', 'Apunta un cobro de un evento: «reserva», «reserva2» (segunda reserva) o «resto» (se suma a lo ya cobrado). Importe CON IVA, que es lo que entra en el banco. Recalcula el estado de pago.', {
    evento_id: z.string(), pago: z.enum(['reserva', 'reserva2', 'resto']), importe: Euros.describe('Importe cobrado con IVA'), fecha: Fecha, metodo: Metodo, cuenta: z.string().optional().describe('CaixaBank, Efectivo… (por defecto, ninguna)'),
  }, async (a, c, d) => {
    const i = await evento(d, a.evento_id);
    if (a.importe <= 0) throw new Error('El importe tiene que ser mayor que 0.');
    const cuenta = await cuentaValida(d, a.cuenta), m = a.metodo as PaymentMethod;
    let n: Ingreso;
    if (a.pago === 'reserva') { if (i.tieneReserva && i.reserva) throw new Error('Este evento ya tiene una reserva apuntada; usa «reserva2» o «resto».'); n = { ...i, tieneReserva: true, numeroReservas: i.numeroReservas ?? 1, reserva: a.importe, fechaCobroReserva: a.fecha, metodoPagoReserva: m, reservaIncluyeIva: true, cuentaReserva: cuenta }; }
    else if (a.pago === 'reserva2') { if (!i.tieneReserva) throw new Error('Primero apunta la reserva.'); if (i.numeroReservas === 2 && i.reserva2) throw new Error('Ya tiene segunda reserva.'); n = { ...i, numeroReservas: 2, reserva2: a.importe, fechaCobroReserva2: a.fecha, metodoPagoReserva2: m, reserva2IncluyeIva: true, cuentaReserva2: cuenta }; }
    else n = { ...i, pagosRecibidos: r2((i.pagosRecibidos ?? 0) + a.importe), fechaPago: a.fecha, metodoPago: m, restanteIncluyeIva: true, cuentaPago: cuenta ?? i.cuentaPago };
    const cobradoNuevo = cobradoDe({ ...n, estadoPago: 'parcial' });
    if (cobradoNuevo > n.total + 0.01) throw new Error(`Con este cobro se cobraría ${cobradoNuevo} € y el evento es de ${n.total} € con IVA. Revisa el importe o el importe del evento.`);
    n.estadoPago = estadoPagoDesdeCobrado(n.total, cobradoNuevo);
    return escribir(c, 'register_payment', a, { entidad: 'evento', entidadId: i.id, antes: { cobrado: cobradoDe(i), estado: i.estadoPago }, despues: { pago: a.pago, importe: a.importe, fecha: a.fecha, cobrado: r2(cobradoNuevo), estado: n.estadoPago } },
      async () => { await guardar('ingresos', toDbIngreso(n), i.id); return { cobro_apuntado: true, evento: eventoResumen(n) }; });
  });

  reg('close_event', 'Cierra un evento si no le falta nada (importe, cobros, gastos con IVA indicado y factura o «sin factura»). Si falta algo, devuelve la lista.', { id: z.string() }, async (a, c, d) => {
    const i = await evento(d, a.id);
    if (i.estadoCierre === 'cerrado') return ok({ ya_cerrado: true });
    const faltas = faltasDetalladas(i, await d.gastosEvento(), (await d.facturasDe(i.id)).length);
    if (faltas.length) return ok({ cerrado: false, falta: faltas.map((f) => f.texto) });
    const n: Ingreso = { ...i, estadoCierre: 'cerrado', cerradoEn: new Date().toISOString() };
    return escribir(c, 'close_event', a, { entidad: 'evento', entidadId: i.id, antes: { estado_cierre: 'abierto' }, despues: { estado_cierre: 'cerrado' } }, async () => { await guardar('ingresos', toDbIngreso(n), i.id); return { cerrado: true }; });
  });

  // ── Gastos ─────────────────────────────────────────────────────────────────
  reg('create_expense', 'Apunta un gasto. Con evento_id es un gasto de ese evento; sin él, un gasto general. Importe SIN IVA y porcentaje de IVA, o sin_iva=true si se pagó sin factura (técnico, montador…). Si es un pago a un socio por trabajar, indica el socio.', {
    concepto: z.string().min(2).max(200), fecha: Fecha, base: Euros.describe('Importe sin IVA'), iva_pct: Iva.optional(), sin_iva: z.boolean().optional(), categoria: z.string().min(2).max(60),
    evento_id: z.string().optional(), proveedor: z.string().max(120).optional(), pagado: z.boolean().optional().describe('true si ya está pagado'), metodo: Metodo.optional(), cuenta: z.string().optional(), socio: z.string().optional(), notas: z.string().max(1000).optional(),
  }, async (a, c, d) => {
    if (!a.sin_iva && a.iva_pct === undefined) throw new Error('Indica iva_pct (0, 4, 10, 21) o sin_iva=true.');
    const pct = a.sin_iva ? 0 : a.iva_pct, imp = desglose(a.base, pct), cuenta = await cuentaValida(d, a.cuenta), socio = await socioValido(d, a.socio), now = new Date().toISOString();
    if (a.evento_id) {
      const i = await evento(d, a.evento_id);
      const g: GastoEvento = { id: uid(), ingresoId: i.id, area: 'montada', fecha: a.fecha, concepto: a.concepto.trim(), categoria: a.categoria.trim(), importe: imp.total, baseImponible: imp.base, porcentajeIVA: pct, importeIVA: imp.iva, totalConIva: imp.total,
        sinIva: !!a.sin_iva, facturaRecibida: !a.sin_iva, estadoPago: a.pagado ? 'pagado' : 'pendiente', proveedor: a.proveedor, metodoPago: a.metodo, cuentaId: cuenta, socioId: socio, observaciones: a.notas, tipo: 'variable', createdAt: now };
      return escribir(c, 'create_expense', a, { entidad: 'gasto_evento', entidadId: g.id, despues: gastoEventoOut(g) }, async () => { await guardar('gastos_evento', toDbGastoEvento(g)); return { creado: true, gasto: gastoEventoOut(g) }; });
    }
    const g: Gasto = { id: uid(), area: 'montada', lineaNegocio: 'montada_sound', fecha: a.fecha, concepto: a.concepto.trim(), categoria: a.categoria.trim(), tipo: 'variable', proveedor: a.proveedor, baseImponible: imp.base, porcentajeIVA: pct, importeIVA: imp.iva, total: imp.total,
      metodoPago: (a.metodo ?? 'transferencia') as PaymentMethod, estadoPago: a.pagado ? 'pagado' : 'pendiente', fechaPago: a.pagado ? a.fecha : undefined, facturaRecibida: !a.sin_iva, deducible: !a.sin_iva && pct > 0, observaciones: a.notas, cuentaId: cuenta, socioId: socio, createdAt: now };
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
    const n: GastoEvento = { ...x.g, estadoPago: 'pagado', metodoPago: (a.metodo ?? x.g.metodoPago) as PaymentMethod | undefined, cuentaId: cuenta ?? x.g.cuentaId };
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
      const { error } = await c.db.from('factura_eventos').insert(nuevos.map((ingreso_id: string) => ({ factura_id: a.factura_id, ingreso_id }))); if (error) throw new Error(error.message); return { vinculados: nuevos };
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
      const { data, error } = await c.db.from('presupuestos').insert({ linea_negocio: 'montada_sound', contenido: p }).select('id,numero').single(); if (error) throw new Error(error.message);
      return { creado: true, id: data.id, numero: data.numero, totales: totalesPresupuesto(p) };
    });
  });

  reg('create_lead', 'Apunta un contacto nuevo en el CRM (lead).', {
    nombre: z.string().min(1).max(200), canal: z.string().min(1).max(60).describe('Instagram, Bodas.net, Web, Recomendación…'), fecha: Fecha.optional(), email: z.string().email().optional(), telefono: z.string().max(40).optional(),
    atiende: z.string().max(80).optional().describe('Persona que lo atiende'), servicio: z.string().max(40).optional(), notas: z.string().max(2000).optional(),
  }, async (a, c) => {
    const l = { id: crypto.randomUUID(), nombre: a.nombre.trim(), email: a.email ?? '', telefono: a.telefono ?? '', contacto: a.atiende ?? '', nif: '', direccion: '', canal: a.canal.trim(), servicio: a.servicio ?? 'otro', estado: 'pendiente', motivo: '', notas: a.notas ?? '', fecha: a.fecha ?? c.hoy, cierre: null };
    return escribir(c, 'create_lead', a, { entidad: 'lead', entidadId: l.id, despues: l }, async () => { const { error } = await c.db.from('sound_leads').insert(l); if (error) throw new Error(error.message); return { creado: true, lead: l }; });
  });
  reg('update_lead', 'Cambia el estado o los datos de un lead (estado: pendiente, convertido, no_convertido; si no se convierte, indica el motivo).', {
    id: z.string(), estado: z.enum(['pendiente', 'convertido', 'no_convertido']).optional(), motivo: z.string().max(300).optional(), notas: z.string().max(2000).optional(), atiende: z.string().max(80).optional(), precio_acordado: Euros.optional(),
  }, async (a, c, d) => {
    const l = (await d.leads()).find((x) => x.id === a.id); if (!l) throw new Error('Lead no encontrado.');
    if (a.estado === 'no_convertido' && !(a.motivo ?? l.motivo)) throw new Error('Indica el motivo de no conversión.');
    const cambio: Record<string, unknown> = { ...(a.estado && { estado: a.estado, cierre: a.estado === 'pendiente' ? null : l.cierre ?? c.hoy }), ...(a.motivo !== undefined && { motivo: a.motivo }), ...(a.notas !== undefined && { notas: a.notas }), ...(a.atiende !== undefined && { contacto: a.atiende }), ...(a.precio_acordado !== undefined && { precio_acordado: a.precio_acordado }) };
    return escribir(c, 'update_lead', a, { entidad: 'lead', entidadId: a.id, antes: Object.fromEntries(Object.keys(cambio).map((k) => [k, l[k] ?? null])), despues: cambio }, async () => { await guardar('sound_leads', cambio, a.id); return { actualizado: true }; });
  });
  reg('create_client', 'Crea un cliente en la Base de datos de La Montada.', { nombre: z.string().min(1).max(200) }, async (a, c) =>
    escribir(c, 'create_client', a, { entidad: 'cliente', despues: { nombre: a.nombre } }, async () => { const { data, error } = await c.db.rpc('crear_carpeta_sound', { p_nombre: a.nombre.trim() }); if (error) throw new Error(error.message); return { creado: true, id: data, aviso: 'Completa sus datos en Base de datos.' }; }));

  // ── Caja y socios ──────────────────────────────────────────────────────────
  reg('add_cash_balance', 'Apunta el saldo real de una cuenta (CaixaBank, Efectivo…) en una fecha. Es una foto del saldo, no un movimiento.', { cuenta: z.string(), fecha: Fecha, importe: z.number().finite().min(-1_000_000).max(10_000_000), nota: z.string().max(300).optional() }, async (a, c, d) => {
    const cuentas = await d.cuentas(), id = await cuentaValida(d, a.cuenta) as string, e = { cuentaId: id, fecha: a.fecha, importe: a.importe, nota: a.nota ?? '' };
    const err = validarSaldo(e, cuentas, c.hoy); if (err) throw new Error(err);
    return escribir(c, 'add_cash_balance', a, { entidad: 'saldo_caja', despues: { cuenta: cuentas.find((x) => x.id === id)?.nombre, fecha: a.fecha, importe: r2(a.importe) } }, async () => {
      const { data, error } = await c.db.from('saldos_caja').insert({ ...toDbSaldo(e), created_by: c.usuario.id }).select('id').single(); if (error) throw new Error(error.message); return { apuntado: true, id: data.id };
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
    escribir(c, 'dismiss_alert', a, { entidad: 'aviso', entidadId: a.aviso_id, despues: { descartado: true } }, async () => { const { error } = await c.db.from('avisos_descartados').upsert({ user_id: c.usuario.id, aviso_id: a.aviso_id }); if (error) throw new Error(error.message); return { descartado: true }; }));
  reg('complete_task', 'Marca una tarea como hecha.', { id: z.string() }, async () => noDisponible('la app todavía no tiene tareas.'));
  reg('create_contract_draft', 'Borrador de contrato.', { plantilla: z.string(), cliente: z.string() }, async () => noDisponible('los contratos se rellenan en la app (Contratos), con su plantilla y plazos; desde aquí todavía no.'));
  reg('create_budget_pdf', 'PDF de un presupuesto.', { id: z.string() }, async () => noDisponible('el PDF se genera en el navegador desde Presupuestos → Descargar PDF.'));
  reg('upload_attachment', 'Adjuntar un documento.', { tipo: z.string(), id: z.string(), nombre: z.string() }, async () => noDisponible('los documentos se suben desde la app; el conector no recibe archivos todavía.'));
}
