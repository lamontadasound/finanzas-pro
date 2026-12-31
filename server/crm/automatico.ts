// CRM automático: guarda los correos de entrada en Supabase, manda los avisos con hora
// (temporizador cada 15 minutos) y aplica los botones de los avisos.
// No hace nada mientras crm_config.automatico sea false.
import type { SupabaseClient } from '@supabase/supabase-js';
import { claveTelefono, enMadrid, normalizarEmail } from '../../src/lib/crmEntrada';
import { avisosDebidos, enRojo, estadoTexto, marcarEtapa, resumenDe, sinContactar, type AvisoDebido, type EtapaLead } from '../../src/lib/crmAvisos';
import { cerrar, diasSinEscribir, nombreLead, sumarDias } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';
import { claves, destinatarios, enviarCorreo, enviarPush, ok, URL_APP } from './envios';
import { firmarAccion, procesar, type Aviso, type Config, type FilaCorreo, type Repo } from './entrada';
import { casoDe, enlaceWhatsApp, fechaLibre, respuestaPreparada, telWhatsApp } from '../../src/lib/crmRespuestas';
import { lineaDeIngreso } from '../../src/lib/contabilidad';
import { mapIngreso } from '../../src/lib/dbMap';
import { conBuzon, hayBuzon, leerNuevos, carpetaClientes, ENTRADA, FALLO_CLAVE, type Marca } from './carpeta';
import { hayIA, lectorClaude, type LeerConIA } from './ia';

export const RUTA_CRM = '/lineas/montada-sound/crm';
/** Texto del aviso en la actividad del lead (sin el nombre). */
export const TIPO_AVISO: Record<AvisoDebido['tipo'], string> = { mismo_dia: '¿Has contactado hoy?', dia_siguiente: 'Sigue sin contactar (en rojo)', julia: 'Sin contactar 2 días (también a Julia)', siete_dias: '7 días: ¿cómo está?' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const dia = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;

export interface ConfigCompleta extends Config { automatico_desde: string | null; revision_desde: string | null; carpeta_uid: number | null; carpeta_validez: string | null; entrada_uid: number | null; entrada_validez: string | null; carpeta_leida_en: string | null; carpeta_resultado: ResultadoCarpeta | null }
export interface ResultadoCarpeta { nuevos: number; leads: number; anadidos: number; errores: number; fallo?: string }
export async function leerConfig(db: SupabaseClient): Promise<ConfigCompleta> {
  const c = ok(await db.from('crm_config').select('automatico,automatico_desde,modo_revision,revision_desde,responsables,ignorar,carpeta_uid,carpeta_validez,entrada_uid,entrada_validez,carpeta_leida_en,carpeta_resultado').eq('id', 1).maybeSingle()) as ConfigCompleta | null;
  return c ?? { automatico: false, automatico_desde: null, modo_revision: true, revision_desde: null, responsables: [], ignorar: [], carpeta_uid: null, carpeta_validez: null, entrada_uid: null, entrada_validez: null, carpeta_leida_en: null, carpeta_resultado: null };
}
/** Contraseña del temporizador (la crea la base de datos con la fila de claves). */
export async function secretos(db: SupabaseClient): Promise<{ tick_secreto: string }> {
  const leer = async () => ok(await db.from('crm_claves').select('tick_secreto').eq('id', 1).maybeSingle()) as { tick_secreto: string } | null;
  const s = (await leer()) ?? (await claves(db), await leer());
  if (!s?.tick_secreto) throw new Error('Faltan las claves del CRM.');
  return s;
}

// ── Avisos a personas ────────────────────────────────────────────────────────
interface Mensaje { titulo: string; cuerpo: string; url: string; acciones?: { accion: string; titulo: string; url: string }[]; correo?: { asunto: string; html: string } }
/** Manda un aviso (push y correo) a unas personas del CRM, o a todas. Sin usuario ni correo → a Julia. */
export async function mandar(db: SupabaseClient, personas: string[] | 'todos', m: Mensaje) {
  const gente = await destinatarios(db), julia = gente.find((g) => g.nombre === 'Julia');
  const lista = personas === 'todos' ? gente.filter((g) => g.usuario || g.email) : [...new Set(personas)].map((n) => { const g = gente.find((x) => x.nombre === n); return g && (g.usuario || g.email) ? g : julia; }).filter((g): g is NonNullable<typeof g> => !!g);
  const vistos = new Set<string>(), out: { a: string; push: number; correo: boolean }[] = [];
  for (const g of lista) {
    if (vistos.has(g.nombre)) continue; vistos.add(g.nombre);
    const p = g.usuario ? await enviarPush(db, g.usuario, { title: m.titulo, body: m.cuerpo, url: m.url, actions: m.acciones }) : 0;
    const c = m.correo ? await enviarCorreo(g.email, m.correo) : false;
    out.push({ a: g.nombre, push: p, correo: c });
  }
  return out;
}
function correoHtml(saludo: string, lineas: string[], botones: { titulo: string; url: string }[]) {
  return `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:14px;color:#1d1d1f;max-width:560px"><p>${esc(saludo)}</p>${lineas.map((l) => `<p>${l}</p>`).join('')}<p style="margin-top:22px">${botones.map((b, i) => `<a href="${b.url}" style="display:inline-block;margin:0 8px 8px 0;background:${i ? '#efe9e4' : '#4b3836'};color:${i ? '#4b3836' : '#fff'};padding:10px 16px;border-radius:999px;text-decoration:none">${esc(b.titulo)}</a>`).join('')}</p></div>`;
}
/** Botón firmado: vale 10 días. */
const boton = (secreto: string, l: Lead, accion: string, ahoraMs: number) => `${URL_APP}/api/crm?ruta=accion&t=${firmarAccion(secreto, l.id, accion, ahoraMs + 10 * 86_400_000)}`;
const abrirLead = (l: Lead, extra = '') => `${RUTA_CRM}?lead=${l.id}${extra}`;
/** Referencia sin datos personales para el correo (se queda en el buzón). */
const ref = (l: Lead) => `Lead #${l.numero ?? '¿?'} (${l.canal || 'sin canal'}${l.fecha_evento ? `, evento ${dia(l.fecha_evento)}` : ''})`;

export function mensajeAviso(a: AvisoDebido, secreto: string, ahoraMs: number, hoy: string): { personas: string[] | 'todos'; m: Mensaje } {
  const l = a.lead, n = nombreLead(l), r = l.contacto?.trim();
  if (a.tipo === 'siete_dias') {
    const dias = diasSinEscribir(l, hoy), titulo = `${n} lleva ${dias} días en ${estadoTexto(l)}. ¿Cómo está?`;
    const opciones: [string, string][] = [['conversacion', 'Sigue en conversación'], ['presupuesto', 'Presupuesto enviado'], ['reunion', 'Reunión / visita'], ['convertido', 'Convertido'], ['perdido', 'Perdido'], ['cerrado', 'Cerrado']];
    return { personas: r ? [r] : ['Julia'], m: {
      titulo, cuerpo: 'Elige cómo está para que el contador vuelva a empezar.', url: abrirLead(l, '&accion=estado'),
      acciones: [{ accion: 'conversacion', titulo: 'Sigue en conversación', url: boton(secreto, l, 'conversacion', ahoraMs) }, { accion: 'abrir', titulo: 'Más opciones', url: abrirLead(l, '&accion=estado') }],
      correo: { asunto: `CRM La Montada · ${ref(l)} lleva ${dias} días en ${estadoTexto(l)}`, html: correoHtml(`Hola, ${r || 'Julia'}:`, [`<b>${esc(ref(l))}</b> lleva ${dias} días en ${esc(estadoTexto(l))}. ¿Cómo está?`], opciones.map(([k, t]) => ({ titulo: t, url: k === 'convertido' || k === 'perdido' ? `${URL_APP}${abrirLead(l, `&accion=${k}`)}` : boton(secreto, l, k, ahoraMs) }))) },
    } };
  }
  const titulo = a.tipo === 'mismo_dia' ? `¿Has contactado hoy con ${n}?` : `${n} sigue sin contactar`;
  const cuerpo = a.tipo === 'mismo_dia' ? `Entró hoy por ${l.canal || 'el CRM'}.` : a.tipo === 'dia_siguiente' ? 'Entró ayer y nadie ha apuntado el contacto. Está en rojo.' : `Lleva 2 días sin contactar${r ? ` (lo lleva ${r})` : ''}.`;
  const personas: string[] | 'todos' = !r ? 'todos' : a.tipo === 'julia' ? [r, 'Julia'] : [r];
  return { personas, m: {
    titulo: r ? titulo : `${titulo} (sin responsable: «Me lo quedo»)`, cuerpo, url: abrirLead(l),
    acciones: [{ accion: 'contactado', titulo: 'Sí, contactado', url: boton(secreto, l, 'contactado', ahoraMs) }, { accion: 'aun_no', titulo: 'Aún no', url: boton(secreto, l, 'aun_no', ahoraMs) }],
    correo: { asunto: `CRM La Montada · ${a.tipo === 'mismo_dia' ? '¿Has contactado hoy con' : 'Sin contactar:'} ${ref(l)}${a.tipo === 'mismo_dia' ? '?' : ''}`, html: correoHtml(`Hola${r && personas !== 'todos' ? `, ${a.tipo === 'julia' ? 'equipo' : r}` : ''}:`, [`${esc(cuerpo)} <b>${esc(ref(l))}</b>.`, ...(!r ? ['No tiene responsable: ábrelo y pulsa «Me lo quedo».'] : [])], [{ titulo: 'Sí, contactado', url: boton(secreto, l, 'contactado', ahoraMs) }, { titulo: 'Aún no', url: boton(secreto, l, 'aun_no', ahoraMs) }, { titulo: 'Abrir el lead', url: `${URL_APP}${abrirLead(l)}` }]) },
  } };
}

/** Varios leads a 7 días de la misma persona: un solo aviso con la lista, no uno por lead. */
export function mensajeSieteDias(leads: Lead[], persona: string, hoy: string): Mensaje {
  const xs = [...leads].sort((a, b) => diasSinEscribir(b, hoy) - diasSinEscribir(a, hoy)), url = `${RUTA_CRM}?vista=volver`;
  return {
    titulo: `${xs.length} leads esperan que les escribas`, cuerpo: 'Llevan 7 días o más sin noticias. Ábrelo para ver la lista.', url,
    correo: { asunto: `CRM La Montada · ${xs.length} leads esperan que les escribas`, html: correoHtml(`Hola, ${persona}:`, ['Llevan 7 días o más sin que nadie les escriba:', xs.map((l) => `<a href="${URL_APP}${abrirLead(l)}">${esc(ref(l))}</a> · ${diasSinEscribir(l, hoy)} días`).join('<br>')], [{ titulo: 'Abrir la lista', url: `${URL_APP}${url}` }]) },
  };
}

const auditar = (db: SupabaseClient, herramienta: string, l: Pick<Lead, 'id' | 'numero'>, antes: object | null, despues: object) =>
  db.from('mcp_auditoria').insert({ user_id: null, via: 'Automático', herramienta, entidad: 'lead', entidad_id: l.id, antes, despues: { lead: `Lead #${l.numero}`, ...despues } }).then(ok);

/** Una pasada del temporizador. `ahora` inyectable para las pruebas. */
export async function tick(db: SupabaseClient, ahora = new Date()) {
  const cfg = await leerConfig(db);
  if (!cfg.automatico || !cfg.automatico_desde) return { activo: false };
  const { fecha: hoy, hora } = enMadrid(ahora), momento = `${hoy} ${hora}`, ms = ahora.getTime();
  const { tick_secreto } = await secretos(db);
  const leads = ok(await db.from('sound_leads').select('*').eq('eliminado', false).eq('estado', 'pendiente').is('anonimizado_en', null).limit(5000)) as Lead[];
  const enviados: { lead: number | undefined; tipo: string; a: unknown }[] = [];
  const semana = new Map<string, AvisoDebido[]>();
  const apuntarAviso = async (a: AvisoDebido, r: { a: string }[]) => {
    await db.from('crm_actividades').insert({ lead_id: a.lead.id, tipo: 'aviso', texto: `Aviso «${TIPO_AVISO[a.tipo]}» a ${r.map((x) => x.a).join(', ') || 'nadie (sin usuarios ni correo)'}`, usuario_id: null });
    await auditar(db, 'crm_aviso', a.lead, null, { aviso: a.tipo, a: r.map((x) => x.a) });
    enviados.push({ lead: a.lead.numero, tipo: a.tipo, a: r });
  };
  for (const a of avisosDebidos(leads, momento, cfg.automatico_desde)) {
    // Se marca antes de mandar y solo si nadie lo ha hecho ya: dos pasadas a la vez no avisan dos veces.
    let q = db.from('sound_leads').update(a.nivel ? { aviso_contacto: a.nivel } : { ultimo_aviso_en: hoy }).eq('id', a.lead.id).eq('estado', 'pendiente');
    q = a.nivel ? q.eq('aviso_contacto', a.nivel - 1) : a.lead.ultimo_aviso_en ? q.eq('ultimo_aviso_en', a.lead.ultimo_aviso_en) : q.is('ultimo_aviso_en', null);
    if (!(ok(await q.select('id')) as unknown[]).length) continue;
    if (a.tipo === 'siete_dias') { const p = a.lead.contacto?.trim() || 'Julia'; semana.set(p, [...(semana.get(p) ?? []), a]); continue; }
    const { personas, m } = mensajeAviso(a, tick_secreto, ms, hoy);
    await apuntarAviso(a, await mandar(db, personas, m));
  }
  for (const [p, xs] of semana) {
    const r = await mandar(db, [p], xs.length === 1 ? mensajeAviso(xs[0], tick_secreto, ms, hoy).m : mensajeSieteDias(xs.map((x) => x.lead), p, hoy));
    for (const a of xs) await apuntarAviso(a, r);
  }
  const resumen = hora >= '09:00' ? await resumenDiario(db, cfg, hoy, momento) : null;
  const carpeta = await buzonEnCadaPasada(db, cfg, hora);
  const programados = await enviarProgramados(db, ahora);
  const primeros = await pedirPrimerMensaje(db, cfg, hoy, hora, tick_secreto, ms);
  return { activo: true, momento, avisos: enviados, resumen, carpeta, primeros, programados };
}

// ── Primer mensaje al lead: se prepara, Julia da el OK y se envía una sola vez ──
/** Lunes a sábado de 8 a 21 y domingo de 10 a 17. Lo que entra fuera se pregunta al abrir. */
export function enHorario(fecha: string, hora: string): boolean {
  const domingo = new Date(`${fecha}T12:00:00Z`).getUTCDay() === 0;
  return domingo ? hora >= '10:00' && hora < '17:00' : hora >= '08:00' && hora < '21:00';
}
/** Cuándo sale el mensaje tras el OK: nunca antes de 15 minutos desde que escribió, y siempre dentro del horario. */
export const MINUTOS_MINIMO = 15;
export function horaDeSalida(escribio: string | null | undefined, ahora: Date): Date {
  let t = Math.max(ahora.getTime(), escribio ? Date.parse(escribio) + MINUTOS_MINIMO * 60_000 : 0);
  for (let i = 0; i < 600; i++) { const m = enMadrid(new Date(t)); if (enHorario(m.fecha, m.hora)) break; t = (Math.floor(t / 300_000) + 1) * 300_000; }
  return new Date(t);
}
/** ¿Tiene La Montada libre el día que pide? Si no se puede mirar, no se afirma nada. */
export async function diaLibre(db: SupabaseClient, l: Pick<Lead, 'fecha_evento'>, hoy: string): Promise<boolean | undefined> {
  if (!l.fecha_evento) return undefined;
  const { data, error } = await db.from('ingresos').select('*').lte('fecha_evento', l.fecha_evento).or(`fecha_evento.eq.${l.fecha_evento},fecha_fin.gte.${l.fecha_evento}`);
  if (error || !data) return undefined;
  return fechaLibre(l.fecha_evento, data.map(mapIngreso).filter((i) => lineaDeIngreso(i) === 'montada_sound').map((i) => ({ fecha: i.fechaEvento ?? '', fin: i.fechaFin, estado: i.estadoPago })), hoy);
}
export function mensajeOK(l: Lead, secreto: string, ahoraMs: number, libre?: boolean): Mensaje {
  const texto = respuestaPreparada(l, casoDe(l), libre), n = nombreLead(l), wa = telWhatsApp(l.telefono), ok = boton(secreto, l, 'enviar', ahoraMs);
  const como = l.email && wa ? 'Elige tú: por correo sale solo desde info@ (unos 15 minutos después de que escribiera, y siempre en horario); por WhatsApp se abre el chat con el mensaje escrito y le das a enviar.' : l.email ? `No ha dejado teléfono. Si das el OK, sale solo por correo a ${esc(l.email)}, unos 15 minutos después de que escribiera y siempre en horario.` : wa ? 'No ha dejado correo. Se abre WhatsApp con el mensaje escrito y le das a enviar.' : 'No ha dejado correo ni teléfono: contéstale por donde escribió.';
  const botones = [...(l.email ? [{ titulo: 'Enviar por correo', url: ok }] : []), ...(wa ? [{ titulo: 'Enviar por WhatsApp', url: `${ok}&por=whatsapp` }] : []), ...(!l.email && !wa ? [{ titulo: 'Ya se lo he enviado', url: boton(secreto, l, 'contactado', ahoraMs) }] : []), { titulo: 'Abrir el lead', url: `${URL_APP}${abrirLead(l)}` }];
  return { titulo: `Nuevo lead: ${n}`, cuerpo: 'Tienes el primer mensaje escrito. Dale a OK para enviarlo.', url: abrirLead(l), ...((l.email || wa) && { acciones: [{ accion: 'abrir', titulo: 'Ver y enviar', url: ok }] }),
    correo: { asunto: `Nuevo lead #${l.numero ?? ''} (${l.canal || 'correo'}) · ¿Envío este mensaje?`, html: correoHtml('Hola, Julia:', [`Ha entrado <b>${esc(n)}</b> por ${esc(l.canal || 'correo')}${l.notas ? `: «${esc(l.notas.slice(0, 400))}»` : '.'}`, `Le escribiría esto:`, `<span style="display:block;background:#f5f2ef;border-radius:12px;padding:14px">${esc(texto).replace(/\n/g, '<br>')}</span>`, como], botones) } };
}
async function pedirPrimerMensaje(db: SupabaseClient, cfg: ConfigCompleta, hoy: string, hora: string, secreto: string, ms: number): Promise<number> {
  if (!cfg.automatico_desde || !enHorario(hoy, hora)) return 0;
  const ls = ok(await db.from('sound_leads').select('*').eq('eliminado', false).eq('estado', 'pendiente').eq('origen', 'correo').is('primer_contacto', null).is('anonimizado_en', null).gte('fecha', cfg.automatico_desde).limit(200)) as Lead[];
  let n = 0;
  for (const l of ls) {
    const clave = `pregunta:${l.id}`, r = await db.from('crm_envios').insert({ clave });
    if (r.error) { if (r.error.code === '23505') continue; throw new Error(r.error.message); }
    const a = await mandar(db, ['Julia'], mensajeOK(l, secreto, ms, await diaLibre(db, l, hoy)));
    // Si no ha salido por ningún lado, se intenta en la siguiente pasada.
    if (!a.some((x) => x.correo || x.push)) { await db.from('crm_envios').delete().eq('clave', clave); continue; }
    n++;
  }
  return n;
}
/** Envía el primer mensaje al cliente y lo apunta en el CRM. Una sola vez por lead. */
export async function enviarPrimera(db: SupabaseClient, leadId: string, texto: string, quien: string | null = null, ahora = new Date(), enviar = enviarCorreo): Promise<{ ok: boolean; texto: string }> {
  const l = ok(await db.from('sound_leads').select('*').eq('id', leadId).maybeSingle()) as Lead | null, t = texto.trim();
  if (!l || l.anonimizado_en) return { ok: false, texto: 'Este lead ya no existe.' };
  if (l.estado !== 'pendiente') return { ok: false, texto: `${nombreLead(l)} ya no está pendiente: no se ha enviado nada.` };
  if (l.primer_contacto) return { ok: false, texto: `A ${nombreLead(l)} ya se le había contactado: no se ha enviado nada.` };
  if (!l.email) return { ok: false, texto: 'Este lead no tiene correo.' };
  if (!t || t.length > 5000) return { ok: false, texto: 'El mensaje está vacío o es demasiado largo.' };
  const clave = `primera:${l.id}`, r = await db.from('crm_envios').insert({ clave });
  if (r.error) return { ok: false, texto: r.error.code === '23505' ? 'Este mensaje ya se había enviado.' : 'No se ha podido enviar. Vuelve a intentarlo.' };
  const sale = horaDeSalida(l.cliente_escribio_en, ahora);
  if (sale.getTime() > ahora.getTime()) {
    const g = await db.from('crm_envios').update({ resultado: { estado: 'programado', texto: t, desde: sale.toISOString(), quien } }).eq('clave', clave);
    if (g.error) { await db.from('crm_envios').delete().eq('clave', clave); return { ok: false, texto: 'No se ha podido guardar. Vuelve a intentarlo.' }; }
    const m = enMadrid(sale);
    return { ok: true, texto: `De acuerdo. Saldrá solo ${m.fecha === enMadrid(ahora).fecha ? 'hoy' : `el ${dia(m.fecha)}`} hacia las ${m.hora}.` };
  }
  if (!await mandarPrimera(db, l, t, quien, ahora, enviar)) {
    await db.from('crm_envios').delete().eq('clave', clave);
    return { ok: false, texto: 'El correo no ha salido. Vuelve a intentarlo.' };
  }
  return { ok: true, texto: `Mensaje enviado a ${nombreLead(l)} y apuntado en el CRM.` };
}
/** Primer mensaje por WhatsApp: devuelve el chat con el texto escrito (lo envía la persona) y lo apunta como contactado. */
export async function primeraWhatsApp(db: SupabaseClient, leadId: string, texto: string, quien: string | null = null, ahora = new Date()): Promise<{ ok: boolean; texto: string; url?: string }> {
  const l = ok(await db.from('sound_leads').select('*').eq('id', leadId).maybeSingle()) as Lead | null, t = texto.trim();
  if (!l || l.anonimizado_en) return { ok: false, texto: 'Este lead ya no existe.' };
  if (l.estado !== 'pendiente') return { ok: false, texto: `${nombreLead(l)} ya no está pendiente.` };
  if (l.primer_contacto) return { ok: false, texto: `A ${nombreLead(l)} ya se le había contactado.` };
  if (!telWhatsApp(l.telefono)) return { ok: false, texto: 'Este lead no tiene un teléfono válido para WhatsApp.' };
  if (!t || t.length > 5000) return { ok: false, texto: 'El mensaje está vacío o es demasiado largo.' };
  const clave = `primera:${l.id}`, resultado = { estado: 'whatsapp' }, r = await db.from('crm_envios').insert({ clave, resultado });
  if (r.error) {
    // Si había un correo esperando su hora, se anula: el cliente recibe un solo mensaje.
    const mio = r.error.code === '23505' ? ok(await db.from('crm_envios').update({ resultado }).eq('clave', clave).eq('resultado->>estado', 'programado').select('clave')) as unknown[] : [];
    if (!mio.length) return { ok: false, texto: r.error.code === '23505' ? 'Este mensaje ya se había enviado.' : 'No se ha podido abrir. Vuelve a intentarlo.' };
  }
  await apuntarPrimera(db, l, t, quien, ahora, 'whatsapp');
  return { ok: true, texto: `Abierto en WhatsApp y apuntado en el CRM.`, url: enlaceWhatsApp(l.telefono, t) };
}
async function mandarPrimera(db: SupabaseClient, l: Lead, t: string, quien: string | null, ahora: Date, enviar: typeof enviarCorreo): Promise<boolean> {
  if (!await enviar(l.email, { asunto: 'Tu solicitud a La Montada', html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:15px">${esc(t).replace(/\r?\n/g, '<br>')}</div>`, texto: t, de: 'La Montada' })) return false;
  await apuntarPrimera(db, l, t, quien, ahora, 'email');
  return true;
}
async function apuntarPrimera(db: SupabaseClient, l: Lead, t: string, quien: string | null, ahora: Date, canal: 'email' | 'whatsapp') {
  const por = canal === 'email' ? 'enviado por correo' : 'abierto en WhatsApp';
  const { fecha: hoy, hora } = enMadrid(ahora);
  const cambio: Partial<Lead> = { primer_contacto: hoy, hora_primer_contacto: hora, ultimo_contacto: hoy, seguimientos: (l.seguimientos ?? 0) + 1, ultimo_aviso_en: null, en_revision: false };
  ok(await db.from('sound_leads').update(cambio).eq('id', l.id));
  await db.from('crm_actividades').insert({ lead_id: l.id, tipo: 'contactado', canal, texto: `Primer mensaje ${por}: ${t}`.slice(0, 2000), usuario_id: quien });
  await auditar(db, 'crm_primer_mensaje', l, null, { enviado: `Primer mensaje ${por}`, ...cambio });
}
/** Los que tienen el OK y ya les toca salir. Si entretanto alguien contactó o cerró el lead, no se envía. */
export async function enviarProgramados(db: SupabaseClient, ahora: Date, enviar = enviarCorreo): Promise<number> {
  const fs = ok(await db.from('crm_envios').select('clave,resultado').like('clave', 'primera:%').eq('resultado->>estado', 'programado').limit(50)) as { clave: string; resultado: { texto: string; desde: string; quien: string | null } }[];
  let n = 0;
  for (const f of fs) {
    if (Date.parse(f.resultado.desde) > ahora.getTime()) continue;
    const l = ok(await db.from('sound_leads').select('*').eq('id', f.clave.slice(8)).maybeSingle()) as Lead | null;
    const vale = !!l && !l.anonimizado_en && l.estado === 'pendiente' && !l.primer_contacto && !!l.email;
    // Se marca antes de enviar: dos pasadas a la vez no lo mandan dos veces.
    const mio = ok(await db.from('crm_envios').update({ resultado: { estado: vale ? 'enviando' : 'anulado' } }).eq('clave', f.clave).eq('resultado->>estado', 'programado').select('clave')) as unknown[];
    if (!mio.length || !vale) continue;
    const salio = await mandarPrimera(db, l, f.resultado.texto, f.resultado.quien, ahora, enviar);
    await db.from('crm_envios').update({ resultado: salio ? { estado: 'enviado' } : { ...f.resultado, estado: 'programado' } }).eq('clave', f.clave);
    if (salio) n++;
  }
  return n;
}

// ── Buzón: bandeja de entrada y carpeta «Ventas» ─────────────────────────────
/** Lee lo nuevo de las dos carpetas y crea o actualiza leads. Guarda hasta dónde ha llegado y el resultado. */
export async function leerCarpeta(db: SupabaseClient, cfg: ConfigCompleta): Promise<ResultadoCarpeta & { primera: boolean; terminado: boolean }> {
  const limite = Date.now() + 28_000, repo = repoSupabase(db, cfg), ia = lector();
  // La función tiene 60 segundos: si la IA tarda, ese correo se trata sin ella.
  const conLimite: LeerConIA | null = ia && ((c, hoy) => Promise.race([ia(c, hoy), new Promise<never>((_, mal) => { setTimeout(() => mal(new Error('La IA ha tardado demasiado.')), 20_000); })]));
  const anotar = async (x: object) => { ok(await db.from('crm_config').update(x).eq('id', 1)); };
  const marca = (uid: number | null, validez: string | null): Marca | null => (uid != null && validez ? { uid, validez } : null);
  const desde = new Date(Date.parse(cfg.carpeta_leida_en ?? new Date().toISOString()) - 3 * 86_400_000), queda = () => Date.now() < limite;
  try {
    const ps = await conBuzon(async (abrir, nombres) => { const clientes = carpetaClientes(nombres); return [
      // Primero «Ventas»: lo que alguien ha puesto ahí es seguro un cliente.
      ...(clientes ? [await abrir(clientes, (b) => leerNuevos(b, marca(cfg.carpeta_uid, cfg.carpeta_validez), desde, async (c) => (await procesar(repo, c, conLimite, { reprocesar: true, carpeta: true })).resultado, (m) => anotar({ carpeta_uid: m.uid, carpeta_validez: m.validez }), queda))] : []),
      await abrir(ENTRADA, (b) => leerNuevos(b, marca(cfg.entrada_uid, cfg.entrada_validez), desde, async (c) => (await procesar(repo, c, conLimite, { entrada: true })).resultado, (m) => anotar({ entrada_uid: m.uid, entrada_validez: m.validez }), queda)),
    ]; });
    const todos = ps.flatMap((p) => p.resultados), n = (x: string) => todos.filter((y) => y === x).length;
    const r: ResultadoCarpeta = { nuevos: todos.length, leads: n('lead_creado'), anadidos: n('actividad'), errores: n('error') };
    // Las pasadas sin correo nuevo no borran el resultado de la última que sí tuvo.
    await anotar({ carpeta_leida_en: new Date().toISOString(), ...((r.nuevos || !cfg.carpeta_resultado || cfg.carpeta_resultado.fallo) && { carpeta_resultado: r }) });
    return { ...r, primera: ps.some((p) => p.primera), terminado: ps.every((p) => p.terminado) };
  } catch (e) {
    await anotar({ carpeta_resultado: { nuevos: 0, leads: 0, anadidos: 0, errores: 0, fallo: (e as Error).message.slice(0, 200) } });
    throw e;
  }
}
/** Con la contraseña rechazada solo se reintenta cada 6 horas: insistir bloquearía el buzón. */
export const tocaLeer = (fallo: string | undefined, hora: string) => fallo !== FALLO_CLAVE || (Number(hora.slice(0, 2)) % 6 === 0 && Number(hora.slice(3, 5)) < 5);
async function buzonEnCadaPasada(db: SupabaseClient, cfg: ConfigCompleta, hora: string) {
  if (!hayBuzon()) return 'sin configurar';
  if (!tocaLeer(cfg.carpeta_resultado?.fallo, hora)) return 'esperando la contraseña';
  try { return await leerCarpeta(db, cfg); } catch (e) { console.error('buzón', (e as Error).message); return 'error'; }
}

/** Resumen de las 9:00 por persona y, en modo revisión, el informe del día anterior. Una vez al día. */
async function resumenDiario(db: SupabaseClient, cfg: ConfigCompleta, hoy: string, momento: string) {
  const r = await db.from('crm_envios').insert({ clave: `resumen:${hoy}` });
  if (r.error) { if (r.error.code === '23505') return 'ya enviado'; throw new Error(r.error.message); }
  const leads = ok(await db.from('sound_leads').select('*').eq('eliminado', false).is('anonimizado_en', null).limit(5000)) as Lead[];
  const salida: Record<string, unknown> = {};
  for (const p of [...new Set([...cfg.responsables, 'Julia'])]) {
    const x = resumenDe(leads, p, momento, cfg.automatico_desde ?? hoy);
    if (!x.nuevos.length && !x.sinContactar.length && !x.sieteDias.length) continue;
    const linea = (t: string, ls: Lead[], f: (l: Lead) => string) => (ls.length ? `<b>${t} (${ls.length})</b><br>${ls.slice(0, 15).map((l) => esc(f(l))).join('<br>')}` : '');
    salida[p] = await mandar(db, [p], {
      titulo: `Tu CRM hoy: ${x.nuevos.length} nuevos · ${x.sinContactar.length} sin contactar · ${x.sieteDias.length} a 7 días`, cuerpo: 'Ábrelo para verlos.', url: `${RUTA_CRM}?vista=pendiente`,
      correo: { asunto: `CRM La Montada · Resumen del ${dia(hoy)}`, html: correoHtml(`Buenos días, ${p}:`, [
        linea('Leads nuevos', x.nuevos, ref), linea('Sin contactar', x.sinContactar, (l) => `${ref(l)}${enRojo(l, momento) ? ' · en rojo' : ''}`), linea('Cumplen 7 días', x.sieteDias, (l) => `${ref(l)} · ${estadoTexto(l)}`)].filter(Boolean), [{ titulo: 'Abrir el CRM', url: `${URL_APP}${RUTA_CRM}?vista=pendiente` }]) },
    });
  }
  if (cfg.carpeta_resultado?.fallo) salida.carpeta = await mandar(db, ['Julia'], {
    titulo: `El CRM no pudo leer el correo info@`, cuerpo: cfg.carpeta_resultado.fallo, url: `${RUTA_CRM}/ajustes`,
    correo: { asunto: `CRM La Montada · No se pudo leer el correo info@`, html: correoHtml('Hola, Julia:', [esc(cfg.carpeta_resultado.fallo)], [{ titulo: 'Abrir los ajustes', url: `${URL_APP}${RUTA_CRM}/ajustes` }]) },
  });
  if (cfg.modo_revision) salida.informe = await informeRevision(db, sumarDias(hoy, -1));
  await db.from('crm_envios').update({ resultado: salida }).eq('clave', `resumen:${hoy}`);
  return salida;
}
/** Cifras de un día de correos y el % de leads aprobados sin cambios. */
export async function cifrasRevision(db: SupabaseClient, dia: string) {
  const desde = new Date(`${dia}T00:00:00+01:00`).toISOString(), hasta = new Date(`${sumarDias(dia, 1)}T00:00:00+01:00`).toISOString();
  const cs = ok(await db.from('crm_correos').select('resultado').gte('procesado_en', desde).lt('procesado_en', hasta)) as { resultado: string }[];
  const rev = ok(await db.from('sound_leads').select('aprobado_sin_cambios').eq('origen', 'correo').not('aprobado_sin_cambios', 'is', null)) as { aprobado_sin_cambios: boolean }[];
  const cuenta = (r: string) => cs.filter((c) => c.resultado === r).length;
  return { dia, recibidos: cs.length, leads_creados: cuenta('lead_creado'), anadidos: cuenta('actividad'), ignorados: cuenta('ignorado'), errores: cuenta('error'), revisados: rev.length, aprobados_sin_cambios_pct: rev.length ? Math.round((rev.filter((x) => x.aprobado_sin_cambios).length / rev.length) * 100) : null };
}
async function informeRevision(db: SupabaseClient, dia: string) {
  const c = await cifrasRevision(db, dia);
  return mandar(db, ['Julia'], {
    titulo: `Correos de ayer: ${c.recibidos} recibidos · ${c.leads_creados} leads · ${c.errores} errores`, cuerpo: `${c.ignorados} ignorados${c.aprobados_sin_cambios_pct != null ? ` · ${c.aprobados_sin_cambios_pct}% aprobados sin cambios` : ''}`, url: `${RUTA_CRM}/correos`,
    correo: { asunto: `CRM La Montada · Modo revisión · ${dia.split('-').reverse().join('/')}`, html: correoHtml('Hola, Julia:', [`Correos recibidos: <b>${c.recibidos}</b><br>Leads creados: <b>${c.leads_creados}</b><br>Añadidos a leads existentes: <b>${c.anadidos}</b><br>Ignorados: <b>${c.ignorados}</b><br>Errores: <b>${c.errores}</b>`, c.aprobados_sin_cambios_pct != null ? `Aprobados sin cambios hasta hoy: <b>${c.aprobados_sin_cambios_pct}%</b> de ${c.revisados}.` : 'Aún no se ha revisado ningún lead.'], [{ titulo: 'Ver los correos', url: `${URL_APP}${RUTA_CRM}/correos` }]) },
  });
}

// ── Botones de los avisos ────────────────────────────────────────────────────
export const ACCIONES: Record<string, string> = { contactado: 'Sí, contactado', aun_no: 'Aún no', conversacion: 'Sigue en conversación', presupuesto: 'Presupuesto enviado', reunion: 'Reunión / visita', cerrado: 'Cerrado' };
export async function aplicarAccion(db: SupabaseClient, leadId: string, accion: string, ahora = new Date()) {
  const l = ok(await db.from('sound_leads').select('*').eq('id', leadId).maybeSingle()) as Lead | null;
  if (!l || l.anonimizado_en) return { ok: false, texto: 'Este lead ya no existe.' };
  if (l.estado !== 'pendiente') return { ok: false, texto: `${nombreLead(l)} ya no está pendiente: no se ha cambiado nada.` };
  const { fecha: hoy, hora } = enMadrid(ahora);
  let cambio: Partial<Lead> = {};
  if (accion === 'contactado') cambio = { ultimo_contacto: hoy, ...(!l.primer_contacto ? { primer_contacto: hoy, hora_primer_contacto: hora } : {}), seguimientos: (l.seguimientos ?? 0) + 1, ultimo_aviso_en: null };
  else if (accion === 'conversacion' || accion === 'presupuesto' || accion === 'reunion') cambio = marcarEtapa(accion as EtapaLead, hoy);
  else if (accion === 'cerrado') cambio = cerrar(hoy);
  else if (accion !== 'aun_no') return { ok: false, texto: 'Botón desconocido.' };
  if (Object.keys(cambio).length) ok(await db.from('sound_leads').update(cambio).eq('id', l.id).eq('estado', 'pendiente'));
  await db.from('crm_actividades').insert({ lead_id: l.id, tipo: accion === 'contactado' ? 'contactado' : accion === 'aun_no' ? 'aviso' : 'estado', texto: `Desde el aviso: ${ACCIONES[accion]}`, usuario_id: null });
  await auditar(db, 'crm_boton_aviso', l, null, { boton: ACCIONES[accion], ...cambio });
  return { ok: true, texto: accion === 'aun_no' ? `De acuerdo: se te volverá a avisar de ${nombreLead(l)}.` : `${nombreLead(l)}: «${ACCIONES[accion]}» apuntado.` };
}

// ── Repo de Supabase para la entrada de correos ──────────────────────────────
export function repoSupabase(db: SupabaseClient, cfg?: ConfigCompleta): Repo {
  let leadsCache: Lead[] | null = null;
  return {
    config: async () => cfg ?? leerConfig(db),
    guardarCorreo: async (c) => {
      const ins = ok(await db.from('crm_correos').upsert(c, { onConflict: 'message_id', ignoreDuplicates: true }).select('*')) as FilaCorreo[];
      if (ins.length) return { fila: ins[0], nuevo: true };
      return { fila: ok(await db.from('crm_correos').select('*').eq('message_id', c.message_id).single()) as FilaCorreo, nuevo: false };
    },
    actualizarCorreo: async (id, cambio) => { ok(await db.from('crm_correos').update(cambio).eq('id', id)); },
    leadsDelContacto: async (email, tel) => {
      leadsCache ??= ok(await db.from('sound_leads').select('*').eq('eliminado', false).is('anonimizado_en', null).limit(10000)) as Lead[];
      return leadsCache.filter((l) => (email && normalizarEmail(l.email) === email) || (tel && claveTelefono(l.telefono) === tel));
    },
    crearLead: async (l) => ok(await db.from('sound_leads').insert(l).select('*').single()) as Lead,
    actualizarLead: async (id, cambio) => { ok(await db.from('sound_leads').update(cambio).eq('id', id)); },
    actividad: async (a) => { ok(await db.from('crm_actividades').insert({ ...a, usuario_id: null })); },
    turno: async () => (ok(await db.rpc('crm_turno')) as string | null) || null,
    auditar: async (h, id, antes, despues) => { ok(await db.from('mcp_auditoria').insert({ user_id: null, via: 'Automático', herramienta: h, entidad: 'lead', entidad_id: id, antes, despues })); },
    avisar: async (a: Aviso) => { await mandar(db, a.personas, { titulo: a.titulo, cuerpo: a.cuerpo, url: a.url, correo: { asunto: 'CRM La Montada · Un cliente ha vuelto a escribir', html: correoHtml('Hola:', [esc(a.titulo.replace(/^.+? ha vuelto/, 'Un lead tuyo ha vuelto'))], [{ titulo: 'Abrir el lead', url: `${URL_APP}${a.url}` }]) } }); },
  };
}

/** Repo que no guarda nada: para «Probar con un ejemplo». Lee los leads reales. */
export function repoSimulado(db: SupabaseClient, cfg: ConfigCompleta): Repo {
  const real = repoSupabase(db, cfg); let n = 0;
  return {
    ...real,
    guardarCorreo: async (c) => ({ fila: { ...c, id: 'prueba', canal: null, resultado: 'pendiente', motivo: '', lead_id: null, datos: null, intentos: 0 }, nuevo: true }),
    actualizarCorreo: async () => {}, crearLead: async (l) => ({ ...l, id: 'prueba-lead', numero: 0 } as Lead), actualizarLead: async () => {}, actividad: async () => {},
    turno: async () => { const r = cfg.responsables; if (!r.length) return null; const { data } = await db.from('crm_config').select('turno').eq('id', 1).maybeSingle(); return r[((data?.turno ?? 0) + n++) % r.length]; },
    auditar: async () => {}, avisar: async () => {},
  };
}
export const lector = (): LeerConIA | null => (hayIA() ? lectorClaude() : null);
export const lineaLead = (l: Lead) => `${nombreLead(l)}${sinContactar(l) ? ' · sin contactar' : ''}`;
