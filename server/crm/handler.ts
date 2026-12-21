// Tarea diaria del CRM (Vercel Cron, por la mañana): «volver a escribir»,
// Perdido – Ghosting a los 30 días, preaviso y borrado de datos personales.
// Apagada mientras crm_config.activo_desde esté vacío.
import type { ServerResponse } from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';
import nodemailer from 'nodemailer';
import { anonimo, faltan, json, servicio, type Peticion } from '../mcp/entorno';
import { hoyISO } from '../mcp/datos';
import { diasSinEscribir, planDiario, tocaEscribir } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';
import { correo, push, vacio, type Paquete } from './mensajes';

const RUTA = '/lineas/montada-sound/crm?vista=volver';
const URL_APP = 'https://finanzas-pro10.vercel.app';
const CORREO = { usuario: (process.env.CORREO_USUARIO ?? '').trim(), clave: (process.env.CORREO_CLAVE ?? '').replace(/\s/g, ''), servidor: process.env.CORREO_SERVIDOR || 'smtp.gmail.com' };
const hayCorreo = () => !!CORREO.usuario && !!CORREO.clave;
const ok = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

/** Claves de los avisos push: se crean solas la primera vez y la privada no sale del servidor. */
async function claves(db: SupabaseClient) {
  const leer = async () => ok(await db.from('crm_claves').select('publica,privada').eq('id', 1).maybeSingle()) as { publica: string; privada: string } | null;
  let k = await leer();
  if (!k) { const n = webpush.generateVAPIDKeys(); await db.from('crm_claves').insert({ id: 1, publica: n.publicKey, privada: n.privateKey }); k = await leer(); }
  if (!k) throw new Error('No se pudieron crear las claves de los avisos.');
  return k;
}
async function enviarPush(db: SupabaseClient, usuario: string, cuerpo: object): Promise<number> {
  const subs = ok(await db.from('crm_push').select('endpoint,datos').eq('user_id', usuario)) as { endpoint: string; datos: webpush.PushSubscription }[];
  if (!subs.length) return 0;
  const k = await claves(db); let n = 0;
  for (const s of subs) {
    try { await webpush.sendNotification(s.datos, JSON.stringify(cuerpo), { vapidDetails: { subject: URL_APP, publicKey: k.publica, privateKey: k.privada }, TTL: 86_400, timeout: 8000 }); n++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await db.from('crm_push').delete().eq('endpoint', s.endpoint); else console.error('push', c ?? (e as Error).message); }
  }
  return n;
}
async function enviarCorreo(para: string, m: { asunto: string; html: string }): Promise<boolean> {
  if (!hayCorreo() || !para) return false;
  try {
    const t = nodemailer.createTransport({ host: CORREO.servidor, port: 465, secure: true, auth: { user: CORREO.usuario, pass: CORREO.clave }, connectionTimeout: 8000 });
    await t.sendMail({ from: `La Montada · CRM <${CORREO.usuario}>`, to: para, subject: m.asunto, html: m.html }); return true;
  } catch (e) { console.error('correo', (e as Error).message); return false; }
}

interface Persona { nombre: string; usuario_id: string | null; email: string | null }
async function destinatarios(db: SupabaseClient) {
  const [ps, us] = await Promise.all([db.from('crm_personas').select('nombre,usuario_id,email').then(ok), db.from('profiles').select('id,email,activo,rol').then(ok)]);
  const perfiles = us as { id: string; email: string; activo: boolean; rol: string }[];
  return (ps as Persona[]).map((p) => { const u = perfiles.find((x) => x.id === p.usuario_id && x.activo); return { nombre: p.nombre, usuario: u?.id ?? null, email: p.email || u?.email || '' }; });
}

export async function ejecutar(db: SupabaseClient, hoy: string) {
  const cfg = ok(await db.from('crm_config').select('activo_desde').eq('id', 1).maybeSingle()) as { activo_desde: string | null } | null;
  const inicio = cfg?.activo_desde ?? null;
  if (!inicio || hoy < inicio) return { activo: false };
  // Una vez al día, aunque la llamen dos veces a la vez.
  const turno = await db.from('crm_ejecuciones').insert({ dia: hoy });
  if (turno.error) { if (turno.error.code === '23505') return { activo: true, ya_hecho: true }; throw new Error(turno.error.message); }
  try {
    const leads = ok(await db.from('sound_leads').select('*').eq('eliminado', false).limit(5000)) as Lead[];
    const plan = planDiario(leads, hoy, inicio);
    const apuntar = async (l: Lead, herramienta: string, antes: object | null, despues: object) => { ok(await db.from('mcp_auditoria').insert({ user_id: null, via: 'Automático', herramienta, entidad: 'lead', entidad_id: l.id, antes, despues: { lead: `Lead #${l.numero}`, ...despues } })); };

    const borrados: Lead[] = [];
    for (const l of plan.borrar) {
      if (ok(await db.rpc('crm_anonimizar', { p_id: l.id })) == null) continue; // alguien lo ha cambiado o mantenido mientras tanto
      borrados.push(l); await apuntar(l, 'crm_borrar_datos', null, { motivo: `30 días ${l.estado === 'cerrado' ? 'cerrado' : 'perdido'}: datos personales borrados` });
    }
    const ghosting: Lead[] = [];
    for (const l of plan.ghosting) {
      // Solo si sigue igual que cuando se leyó.
      let q = db.from('sound_leads').update({ estado: 'no_convertido', motivo_perdida: 'ghosting', cierre: hoy }).eq('id', l.id).eq('estado', 'pendiente');
      q = l.ultimo_contacto ? q.eq('ultimo_contacto', l.ultimo_contacto) : q.is('ultimo_contacto', null);
      if (!(ok(await q.select('id')) as unknown[]).length) continue;
      ghosting.push(l); await apuntar(l, 'crm_ghosting', { estado: 'pendiente' }, { estado: 'no_convertido', motivo_perdida: 'ghosting', motivo: '30 días sin respuesta' });
    }

    const lunes = new Date(`${hoy}T12:00:00Z`).getUTCDay() === 1, cerrados = new Set(ghosting.map((l) => l.id));
    const volver = (lunes ? leads.filter((l) => tocaEscribir(l, hoy) && !cerrados.has(l.id)) : plan.avisar).sort((a, b) => diasSinEscribir(b, hoy) - diasSinEscribir(a, hoy));
    const gente = await destinatarios(db), jefe = gente.find((g) => g.nombre === 'Julia')!;
    const nombres = new Set([...volver, ...ghosting, ...plan.preavisar.map((x) => x.lead)].map((l) => l.contacto.trim()));
    const envios: { persona: string; a: string; push: number; correo: boolean; leads: number }[] = [];
    for (const n of nombres) {
      const de = (l: Lead) => l.contacto.trim() === n;
      const p: Paquete = { persona: n || 'Julia', lunes, volver: volver.filter(de), ghosting: ghosting.filter(de), preavisar: plan.preavisar.filter((x) => de(x.lead)) };
      if (vacio(p)) continue;
      // Sin responsable, o responsable sin usuario ni correo: le llega a Julia.
      const g = gente.find((x) => x.nombre === n), a = g && (g.usuario || g.email) ? g : jefe;
      if (a === jefe && n !== 'Julia') p.persona = `Julia (leads ${n ? `de ${n}` : 'sin asignar'})`;
      envios.push({ persona: n || 'Sin asignar', a: a.nombre, leads: p.volver.length, push: a.usuario ? await enviarPush(db, a.usuario, push(p, RUTA)) : 0, correo: await enviarCorreo(a.email, correo(p, URL_APP + RUTA, hoy)) });
    }
    for (const l of volver) { ok(await db.from('sound_leads').update({ ultimo_aviso_en: hoy }).eq('id', l.id).eq('estado', 'pendiente')); await apuntar(l, 'crm_aviso', null, { aviso: 'Volver a escribir', responsable: l.contacto || 'Sin asignar', dias: diasSinEscribir(l, hoy) }); }
    for (const x of plan.preavisar) { ok(await db.from('sound_leads').update({ aviso_borrado_en: hoy, aviso_borrado_para: x.para }).eq('id', x.lead.id)); await apuntar(x.lead, 'crm_preaviso_borrado', null, { se_borra_el: x.fecha }); }
    const resultado = { avisados: volver.length, ghosting: ghosting.length, preavisos: plan.preavisar.length, borrados: borrados.length, envios };
    await db.from('crm_ejecuciones').update({ resultado }).eq('dia', hoy);
    return { activo: true, ...resultado };
  } catch (e) { await db.from('crm_ejecuciones').delete().eq('dia', hoy); throw e; } // mañana (o al repetir) sigue donde se quedó
}

export default async function handler(req: Peticion, res: ServerResponse) {
  const ruta = new URL(req.url ?? '/', 'http://x').searchParams.get('ruta') ?? '';
  const auth = req.headers.authorization ?? '';
  try {
    if (faltan().length) return json(res, 503, { error: 'Falta configurar el servidor en Vercel.' });
    const db = servicio();
    if (ruta === 'clave') return json(res, 200, { clave: (await claves(db)).publica, correo: hayCorreo() });
    if (ruta === 'prueba') {
      // Un aviso de prueba, solo a quien lo pide.
      if (req.method !== 'POST') return json(res, 405, { error: 'Usa POST.' });
      const { data } = await anonimo().auth.getUser(auth.replace(/^Bearer /i, ''));
      if (!data.user) return json(res, 401, { error: 'Inicia sesión.' });
      const n = await enviarPush(db, data.user.id, { title: 'Avisos del CRM activados', body: 'Así te llegará «Volver a escribir a…».', url: RUTA });
      const c = await enviarCorreo(data.user.email ?? '', { asunto: 'CRM La Montada · Aviso de prueba', html: '<p>Los avisos del CRM por correo funcionan.</p>' });
      return json(res, 200, { push: n, correo: c, correo_configurado: hayCorreo() });
    }
    const secreto = process.env.CRON_SECRET;
    if (secreto && auth !== `Bearer ${secreto}`) return json(res, 401, { error: 'No autorizado.' });
    const r = await ejecutar(db, hoyISO());
    // Sin secreto, quien llame desde fuera no ve nada de los leads.
    return json(res, 200, secreto ? r : { ok: true });
  } catch (e) { console.error('crm', e); if (!res.headersSent) json(res, 500, { error: 'Error interno de la tarea del CRM.' }); }
}
