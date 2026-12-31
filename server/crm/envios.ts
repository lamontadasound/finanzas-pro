// Envío de avisos del CRM: push (web push) y correo (SMTP). Lo usan la tarea diaria y el temporizador.
import type { SupabaseClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';
import nodemailer from 'nodemailer';

export const URL_APP = 'https://finanzas-pro10.vercel.app';
const usuario = (process.env.CORREO_USUARIO ?? '').trim(), deGmail = /@gmail\.com$/i.test(usuario);
// Las contraseñas de aplicación de Gmail se copian con espacios; las demás se dejan como están.
const CORREO = { usuario, clave: (process.env.CORREO_CLAVE ?? '').trim().replace(deGmail ? /\s/g : /$^/, ''), servidor: process.env.CORREO_SERVIDOR || (deGmail ? 'smtp.gmail.com' : 'smtp.hostinger.com') };
export const hayCorreo = () => !!CORREO.usuario && !!CORREO.clave;
export const ok = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

/** Claves de los avisos push: se crean solas la primera vez y la privada no sale del servidor. */
export async function claves(db: SupabaseClient) {
  const leer = async () => ok(await db.from('crm_claves').select('publica,privada').eq('id', 1).maybeSingle()) as { publica: string; privada: string } | null;
  let k = await leer();
  if (!k?.publica || !k.privada) { const n = webpush.generateVAPIDKeys(); await db.from('crm_claves').upsert({ id: 1, publica: n.publicKey, privada: n.privateKey }, { onConflict: 'id' }); k = await leer(); }
  if (!k?.publica) throw new Error('No se pudieron crear las claves de los avisos.');
  return k;
}
export async function enviarPush(db: SupabaseClient, usuario: string, cuerpo: object): Promise<number> {
  const subs = ok(await db.from('crm_push').select('endpoint,datos').eq('user_id', usuario)) as { endpoint: string; datos: webpush.PushSubscription }[];
  if (!subs.length) return 0;
  const k = await claves(db); let n = 0;
  for (const s of subs) {
    try { await webpush.sendNotification(s.datos, JSON.stringify(cuerpo), { vapidDetails: { subject: URL_APP, publicKey: k.publica, privateKey: k.privada }, TTL: 86_400, timeout: 8000 }); n++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await db.from('crm_push').delete().eq('endpoint', s.endpoint); else console.error('push', c ?? (e as Error).message); }
  }
  return n;
}
export async function enviarCorreo(para: string, m: { asunto: string; html: string; texto?: string; messageId?: string; de?: string; adjuntos?: { filename: string; content: Buffer; contentType: string }[] }): Promise<boolean> {
  if (!hayCorreo() || !para) return false;
  try {
    const t = nodemailer.createTransport({ host: CORREO.servidor, port: 465, secure: true, auth: { user: CORREO.usuario, pass: CORREO.clave }, connectionTimeout: 8000 });
    await t.sendMail({ from: `${m.de ?? 'La Montada · CRM'} <${CORREO.usuario}>`, to: para, subject: m.asunto, html: m.html, ...(m.texto && { text: m.texto }), ...(m.messageId && { messageId: m.messageId }), ...(m.adjuntos && { attachments: m.adjuntos }) }); return true;
  } catch (e) { console.error('correo', (e as Error).message); return false; }
}

export interface Persona { nombre: string; usuario_id: string | null; email: string | null }
export async function destinatarios(db: SupabaseClient) {
  const [ps, us] = await Promise.all([db.from('crm_personas').select('nombre,usuario_id,email').then(ok), db.from('profiles').select('id,email,activo,rol').then(ok)]);
  const perfiles = us as { id: string; email: string; activo: boolean; rol: string }[];
  return (ps as Persona[]).map((p) => { const u = perfiles.find((x) => x.id === p.usuario_id && x.activo); return { nombre: p.nombre, usuario: u?.id ?? null, email: p.email || u?.email || '' }; });
}

