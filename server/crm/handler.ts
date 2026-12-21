// Tarea diaria del CRM (Vercel Cron, por la mañana): «volver a escribir»,
// Perdido – Ghosting a los 30 días, preaviso y borrado de datos personales.
// Apagada mientras crm_config.activo_desde esté vacío.
import type { ServerResponse } from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';
import { anonimo, cuerpo, faltan, json, servicio, type Peticion } from '../mcp/entorno';
import { cabecerasUtiles, deFila, autorizadoBasic, firmaMailgun, leerAccion, leerAviso, procesar, type FilaCorreo } from './entrada';
import { ACCIONES, RUTA_CRM, aplicarAccion, cifrasRevision, leerConfig, lector, procesarCorreo, repoSimulado, repoSupabase, secretos, tick } from './automatico';
import { hayIA } from './ia';
import { enMadrid, textoDe } from '../../src/lib/crmEntrada';
import { hoyISO } from '../mcp/datos';
import { diasSinEscribir, planDiario, tocaEscribir } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';
import { correo, push, vacio, type Paquete } from './mensajes';
import { URL_APP, claves, destinatarios, enviarCorreo, enviarPush, hayCorreo, ok } from './envios';

const RUTA = '/lineas/montada-sound/crm?vista=volver';
export async function ejecutar(db: SupabaseClient, hoy: string) {
  const cfg = ok(await db.from('crm_config').select('activo_desde').eq('id', 1).maybeSingle()) as { activo_desde: string | null } | null;
  const inicio = cfg?.activo_desde ?? null;
  // Con el CRM automático encendido, el aviso de 7 días lo manda el temporizador (con hora y botones).
  const auto = ok(await db.from('crm_config').select('automatico').eq('id', 1).maybeSingle()) as { automatico?: boolean } | null;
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
    const volver = (auto?.automatico ? [] : lunes ? leads.filter((l) => tocaEscribir(l, hoy) && !cerrados.has(l.id)) : plan.avisar).sort((a, b) => diasSinEscribir(b, hoy) - diasSinEscribir(a, hoy));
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

/** Usuario de la app que llama (token de Supabase) y su cliente con sus permisos (RLS). */
async function usuario(auth: string) {
  const token = auth.replace(/^Bearer /i, '');
  const { data } = await anonimo().auth.getUser(token);
  if (!data.user) return null;
  const { createClient } = await import('@supabase/supabase-js');
  const { SUPABASE_URL, SUPABASE_ANON } = await import('../mcp/entorno');
  return { user: data.user, db: createClient(SUPABASE_URL, SUPABASE_ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } }) };
}
const pagina = (res: ServerResponse, status: number, titulo: string, cuerpoHtml: string) => {
  res.statusCode = status; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex');
  res.end(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title><body style="font-family:-apple-system,Segoe UI,sans-serif;max-width:420px;margin:15vh auto;padding:0 20px;color:#1d1d1f;text-align:center"><h1 style="font-size:20px">${titulo}</h1>${cuerpoHtml}<p style="margin-top:28px"><a href="${URL_APP}${RUTA_CRM}" style="color:#4b3836">Abrir el CRM</a></p></body></html>`);
};
const ESCAPE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPE[c]);
/** Ejemplo de «Enviar correo de prueba» (datos inventados). */
const EJEMPLO = (n: string) => ({ asunto: `Nueva solicitud de Prueba ${n}`, texto: `Tienes una nueva solicitud de información.\n\nNombre: Cliente de Prueba ${n}\nEmail: prueba+${n}@example.com\nTeléfono: 600 000 ${n.slice(-3)}\nFecha del evento: 12/06/2027\nNúmero de invitados: 150\nLugar de celebración: Toledo\nMensaje: Correo de prueba del CRM. Buscamos DJ y sonorización para la boda.\n\n(Este correo lo ha mandado la app desde Ajustes → CRM.)` });

export default async function handler(req: Peticion, res: ServerResponse) {
  const q = new URL(req.url ?? '/', 'http://x').searchParams, ruta = q.get('ruta') ?? '';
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
    if (ruta === 'entrada') {
      // Lo llama el servicio de correo de entrada. Contraseña en la URL (Basic) o firma de Mailgun.
      if (req.method !== 'POST') return json(res, 405, { error: 'Usa POST.' });
      const body = await cuerpo(req) as any, { entrada_secreto } = await secretos(db);
      const firmaMg = (process.env.MAILGUN_SIGNING_KEY ?? '').trim();
      if (!autorizadoBasic(auth, entrada_secreto) && !(firmaMg && firmaMailgun(body, firmaMg, Date.now()))) return json(res, 401, { error: 'No autorizado.' });
      let correoIn;
      try { correoIn = leerAviso(body, new Date().toISOString()); } catch (e) { return json(res, 400, { error: (e as Error).message }); }
      const cfg = await leerConfig(db);
      if (!cfg.automatico) {
        // Apagado: se guarda sin procesar (nada se pierde) y se puede reprocesar al encenderlo.
        const { guardarCorreo, actualizarCorreo } = repoSupabase(db, cfg);
        const { fila, nuevo } = await guardarCorreo({ message_id: correoIn.messageId, recibido_en: correoIn.recibido, de: correoIn.de, de_nombre: correoIn.deNombre, asunto: correoIn.asunto.slice(0, 500), texto: textoDe(correoIn).slice(0, 20_000), adjuntos: correoIn.adjuntos, cabeceras: cabecerasUtiles(correoIn) });
        if (nuevo) await actualizarCorreo(fila.id, { motivo: 'CRM automático apagado: guardado sin procesar.' });
        return json(res, 200, { ok: true, guardado: true });
      }
      const s = await procesarCorreo(db, correoIn);
      // Al servicio de correo le basta con un 200: un error nuestro queda guardado para reprocesar.
      return json(res, 200, { ok: true, resultado: s.resultado });
    }
    if (ruta === 'tick') {
      const { tick_secreto } = await secretos(db);
      const llega = String(req.headers['x-crm-tick'] ?? '');
      if (!tick_secreto || llega.length !== tick_secreto.length || !timingSafeEqual(Buffer.from(llega), Buffer.from(tick_secreto))) return json(res, 401, { error: 'No autorizado.' });
      const r = await tick(db);
      return json(res, 200, { ok: true, activo: r.activo, avisos: 'avisos' in r ? r.avisos?.length : 0 });
    }
    if (ruta === 'accion') {
      // Botones de los avisos (push y correo). GET enseña el botón (los antivirus del correo abren los enlaces); POST lo aplica.
      const { tick_secreto } = await secretos(db), t = q.get('t') ?? '';
      const a = leerAccion(tick_secreto, t, Date.now());
      if (!a || !ACCIONES[a.a]) return req.method === 'POST' ? json(res, 400, { ok: false, texto: 'El enlace ha caducado.' }) : pagina(res, 400, 'Enlace caducado', '<p>Ábrelo desde el CRM.</p>');
      if (req.method === 'POST') {
        const r = await aplicarAccion(db, a.l, a.a);
        return (req.headers.accept ?? '').includes('text/html') ? pagina(res, 200, r.ok ? 'Hecho' : 'Sin cambios', `<p>${esc(r.texto)}</p>`) : json(res, 200, r);
      }
      return pagina(res, 200, esc(ACCIONES[a.a]), `<form method="post"><button style="font:inherit;background:#4b3836;color:#fff;border:0;padding:12px 22px;border-radius:999px">Confirmar «${esc(ACCIONES[a.a])}»</button></form>`);
    }
    if (ruta === 'reprocesar' || ruta === 'probar_correo' || ruta === 'ajustes_entrada') {
      if (req.method !== 'POST' && ruta !== 'ajustes_entrada') return json(res, 405, { error: 'Usa POST.' });
      const u = await usuario(auth);
      if (!u) return json(res, 401, { error: 'Inicia sesión.' });
      // Permiso: quien puede editar el CRM (lo decide la propia base de datos).
      const { data: puede } = await db.rpc('has_section_perm', { p_user_id: u.user.id, p_linea: 'montada_sound', p_section: 'crm', p_action: 'edit' });
      if (!puede) return json(res, 403, { error: 'No tienes permiso para editar el CRM.' });
      const cfg = await leerConfig(db);
      if (ruta === 'ajustes_entrada') {
        // La URL lleva la contraseña del webhook: solo la ve quien administra la app.
        const { data: perfil } = await db.from('profiles').select('rol').eq('id', u.user.id).maybeSingle();
        const { entrada_secreto } = await secretos(db);
        return json(res, 200, { admin: perfil?.rol === 'admin', webhook: perfil?.rol === 'admin' ? `${URL_APP.replace('https://', `https://crm:${entrada_secreto}@`)}/api/crm?ruta=entrada` : null, ia: hayIA(), correo: hayCorreo(), mailgun: !!(process.env.MAILGUN_SIGNING_KEY ?? '').trim(), revision: await cifrasRevision(db, enMadrid(new Date()).fecha) });
      }
      if (ruta === 'reprocesar') {
        const body = await cuerpo(req) as { id?: string };
        const f = ok(await db.from('crm_correos').select('*').eq('id', body.id ?? '').maybeSingle()) as FilaCorreo | null;
        if (!f) return json(res, 404, { error: 'Correo no encontrado.' });
        const s = await procesar(repoSupabase(db, { ...cfg, automatico: cfg.automatico }), deFila(f), lector(), { reprocesar: true });
        await db.from('mcp_auditoria').insert({ user_id: u.user.id, via: 'App', herramienta: 'crm_reprocesar_correo', entidad: 'correo', entidad_id: f.id, antes: { resultado: f.resultado }, despues: { resultado: s.resultado, motivo: s.motivo } });
        return json(res, 200, s);
      }
      // «Enviar correo de prueba»: de verdad a la dirección de entrada si hay correo configurado; si no, simulado.
      const n = String(Date.now()).slice(-6), ej = EJEMPLO(n);
      if (hayCorreo() && cfg.direccion_entrada && cfg.automatico) {
        const id = `prueba-${n}-${crypto.randomUUID()}@finanzas-pro`;
        const enviado = await enviarCorreo(cfg.direccion_entrada, { asunto: ej.asunto, html: `<pre style="font-family:inherit">${esc(ej.texto)}</pre>`, texto: ej.texto, messageId: `<${id}>` });
        return json(res, 200, { modo: 'real', enviado, message_id: id });
      }
      const s = await procesar(repoSimulado(db, cfg), { messageId: `prueba-${n}`, de: 'solicitudes@bodas.net', deNombre: 'Bodas.net', para: cfg.direccion_entrada, asunto: ej.asunto, texto: ej.texto, html: '', cabeceras: {}, adjuntos: [], recibido: new Date().toISOString() }, lector());
      return json(res, 200, { modo: 'simulado', motivo_simulado: !cfg.automatico ? 'El CRM automático está apagado' : !cfg.direccion_entrada ? 'Falta la dirección de entrada' : 'Falta el correo de envío (CORREO_USUARIO / CORREO_CLAVE)', ...s });
    }
    const secreto = process.env.CRON_SECRET;
    if (secreto && auth !== `Bearer ${secreto}`) return json(res, 401, { error: 'No autorizado.' });
    const r = await ejecutar(db, hoyISO());
    // Sin secreto, quien llame desde fuera no ve nada de los leads.
    return json(res, 200, secreto ? r : { ok: true });
  } catch (e) { console.error('crm', e); if (!res.headersSent) json(res, 500, { error: 'Error interno de la tarea del CRM.' }); }
}
