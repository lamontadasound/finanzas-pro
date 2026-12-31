// Tarea diaria del CRM (Vercel Cron, por la mañana): «volver a escribir»,
// Perdido – Ghosting a los 30 días, preaviso y borrado de datos personales.
// Apagada mientras crm_config.activo_desde esté vacío.
import type { ServerResponse } from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';
import { anonimo, cuerpo, faltan, json, servicio, type Peticion } from '../mcp/entorno';
import { deFila, leerAccion, procesar, type FilaCorreo } from './entrada';
import { ENTRADA, carpetaClientes, conBuzon, hayBuzon } from './carpeta';
import { ACCIONES, RUTA_CRM, aplicarAccion, cifrasRevision, diaLibre, enviarPrimera, leerCarpeta, primeraWhatsApp, leerConfig, lector, repoSimulado, repoSupabase, secretos, tick } from './automatico';
import { hayIA } from './ia';
import { casoDe, respuestaPreparada, telWhatsApp } from '../../src/lib/crmRespuestas';
import { enMadrid } from '../../src/lib/crmEntrada';
import { hoyISO } from '../mcp/datos';
import { diasSinEscribir, planDiario, tocaEscribir } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';
import { correo, push, vacio, type Paquete } from './mensajes';
import * as fichajes from './fichajes';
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
/** Ejemplo de «Probar con un ejemplo» (datos inventados). */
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
      if (a?.a === 'enviar') {
        if (req.method === 'POST') {
          const b = await cuerpo(req) as { texto?: string; por?: string }, texto = String(b.texto ?? '');
          if (b.por === 'whatsapp') {
            const w = await primeraWhatsApp(db, a.l, texto);
            if (w.url) { res.statusCode = 303; res.setHeader('Location', w.url); res.setHeader('Cache-Control', 'no-store'); return res.end(); }
            return pagina(res, 200, 'No enviado', `<p>${esc(w.texto)}</p>`);
          }
          const r = await enviarPrimera(db, a.l, texto); return pagina(res, 200, r.ok ? 'Hecho' : 'No enviado', `<p>${esc(r.texto)}</p>`);
        }
        const l = ok(await db.from('sound_leads').select('*').eq('id', a.l).maybeSingle()) as Lead | null, wa = !!l && !!telWhatsApp(l.telefono);
        if (!l || l.anonimizado_en || l.estado !== 'pendiente' || l.primer_contacto || (!l.email && !wa)) return pagina(res, 200, 'Nada que enviar', '<p>A este lead ya se le ha contactado o ya no está pendiente.</p>');
        const b1 = (por: string, t: string, claro: boolean) => `<button name="por" value="${por}" style="font:inherit;width:100%;background:${claro ? '#fff' : '#4b3836'};color:${claro ? '#4b3836' : '#fff'};border:1px solid #4b3836;padding:14px 22px;border-radius:999px;margin-top:10px">${t}</button>`;
        // El canal pulsado en el aviso va primero; el otro queda debajo por si se cambia de idea.
        const orden = q.get('por') === 'whatsapp' ? ['whatsapp', 'correo'] : ['correo', 'whatsapp'], botones = orden.filter((x) => (x === 'correo' ? l.email : wa)).map((x, i) => b1(x, x === 'correo' ? 'Enviar por correo' : 'Enviar por WhatsApp', i > 0)).join('');
        const libre = await diaLibre(db, l, enMadrid(new Date()).fecha);
        return pagina(res, 200, 'Primer mensaje', `${libre === false ? '<p><b>Ojo: ese día ya hay un evento.</b> Mira si podéis antes de contestar.</p>' : ''}<p>Para ${esc([l.nombre, l.email, l.telefono].filter(Boolean).join(' · '))}. Puedes cambiarlo antes de enviar.</p><form method="post"><textarea name="texto" maxlength="5000" rows="14" style="width:100%;box-sizing:border-box;font:inherit;padding:12px;border-radius:12px;border:1px solid #ccc">${esc(respuestaPreparada(l, casoDe(l), libre))}</textarea>${botones}</form>${wa ? '<p style="font-size:13px;color:#6e6e73">WhatsApp se abre con el mensaje escrito: solo tienes que darle a enviar.</p>' : ''}`);
      }
      if (!a || !ACCIONES[a.a]) return req.method === 'POST' ? json(res, 400, { ok: false, texto: 'El enlace ha caducado.' }) : pagina(res, 400, 'Enlace caducado', '<p>Ábrelo desde el CRM.</p>');
      if (req.method === 'POST') {
        const r = await aplicarAccion(db, a.l, a.a);
        return (req.headers.accept ?? '').includes('text/html') ? pagina(res, 200, r.ok ? 'Hecho' : 'Sin cambios', `<p>${esc(r.texto)}</p>`) : json(res, 200, r);
      }
      return pagina(res, 200, esc(ACCIONES[a.a]), `<form method="post"><button style="font:inherit;background:#4b3836;color:#fff;border:0;padding:12px 22px;border-radius:999px">Confirmar «${esc(ACCIONES[a.a])}»</button></form>`);
    }
    if (ruta === 'reprocesar' || ruta === 'probar_correo' || ruta === 'ajustes_entrada' || ruta === 'leer_carpeta' || ruta === 'enviar_primera') {
      if (req.method !== 'POST' && ruta !== 'ajustes_entrada') return json(res, 405, { error: 'Usa POST.' });
      const u = await usuario(auth);
      if (!u) return json(res, 401, { error: 'Inicia sesión.' });
      // Permiso: quien puede editar el CRM (lo decide la propia base de datos).
      const { data: puede } = await db.rpc('has_section_perm', { p_user_id: u.user.id, p_linea: 'montada_sound', p_section: 'crm', p_action: 'edit' });
      if (!puede) return json(res, 403, { error: 'No tienes permiso para editar el CRM.' });
      const cfg = await leerConfig(db);
      if (ruta === 'ajustes_entrada') return json(res, 200, { ia: hayIA(), buzon: hayBuzon(), revision: await cifrasRevision(db, enMadrid(new Date()).fecha) });
      if (ruta === 'enviar_primera') { const b = await cuerpo(req) as { lead?: string; texto?: string; por?: string }; return json(res, 200, await (b.por === 'whatsapp' ? primeraWhatsApp : enviarPrimera)(db, String(b.lead ?? ''), String(b.texto ?? ''), u.user.id)); }
      if (ruta === 'leer_carpeta') {
        if (!hayBuzon()) return json(res, 400, { error: 'Falta la contraseña del buzón en Vercel (CORREO_USUARIO / CORREO_CLAVE).' });
        try {
          // Apagado: solo comprueba que se puede abrir la carpeta.
          if (!cfg.automatico) return json(res, 200, { modo: 'comprobar', ...(await conBuzon(async (abrir, carpetas) => ({ total: await abrir(ENTRADA, async (b) => b.total), clientes: carpetaClientes(carpetas), carpetas }))) });
          return json(res, 200, { modo: 'leer', ...(await leerCarpeta(db, cfg)) });
        } catch (e) { console.error('carpeta', (e as Error).message); return json(res, 502, { error: (e as Error).message }); }
      }
      if (ruta === 'reprocesar') {
        const body = await cuerpo(req) as { id?: string };
        const f = ok(await db.from('crm_correos').select('*').eq('id', body.id ?? '').maybeSingle()) as FilaCorreo | null;
        if (!f) return json(res, 404, { error: 'Correo no encontrado.' });
        const s = await procesar(repoSupabase(db, cfg), deFila(f), lector(), { reprocesar: true, carpeta: true });
        await db.from('mcp_auditoria').insert({ user_id: u.user.id, via: 'App', herramienta: 'crm_reprocesar_correo', entidad: 'correo', entidad_id: f.id, antes: { resultado: f.resultado }, despues: { resultado: s.resultado, motivo: s.motivo } });
        return json(res, 200, s);
      }
      // «Probar con un ejemplo»: pasa un correo inventado por el mismo proceso, sin guardar nada.
      const n = String(Date.now()).slice(-6), ej = EJEMPLO(n);
      const s = await procesar(repoSimulado(db, cfg), { messageId: `prueba-${n}`, de: 'solicitudes@bodas.net', deNombre: 'Bodas.net', para: '', asunto: ej.asunto, texto: ej.texto, html: '', cabeceras: {}, adjuntos: [], recibido: new Date().toISOString() }, null, { carpeta: true });
      return json(res, 200, s);
    }
    if (ruta === 'fichajes_preparar' || ruta === 'fichajes_enviar') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Usa POST.' });
      const u = await usuario(auth);
      if (!u) return json(res, 401, { error: 'Inicia sesión.' });
      // Datos del personal: solo administración.
      const { data: admin } = await db.rpc('is_admin', { p_user_id: u.user.id });
      if (admin !== true) return json(res, 403, { error: 'Solo la administración puede hacer esto.' });
      const b = await cuerpo(req) as { trimestre?: string; id?: string; repetir?: boolean };
      try { return json(res, 200, ruta === 'fichajes_preparar' ? await fichajes.preparar(db, String(b.trimestre ?? ''), hoyISO()) : await fichajes.enviar(db, String(b.id ?? ''), u.user.id, b.repetir === true)); }
      catch (e) { console.error('fichajes', (e as Error).message); return json(res, 400, { error: (e as Error).message }); }
    }
    const secreto = process.env.CRON_SECRET;
    if (secreto && auth !== `Bearer ${secreto}`) return json(res, 401, { error: 'No autorizado.' });
    await fichajes.prepararAutomatico(db, hoyISO()).catch((e: Error) => console.error('fichajes', e.message)); // no frena el CRM
    const r = await ejecutar(db, hoyISO());
    // Sin secreto, quien llame desde fuera no ve nada de los leads.
    return json(res, 200, secreto ? r : { ok: true });
  } catch (e) { console.error('crm', e); if (!res.headersSent) json(res, 500, { error: 'Error interno de la tarea del CRM.' }); }
}
