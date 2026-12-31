// Fichajes: trae las jornadas de la app de stock, guarda el PDF del trimestre en los documentos
// de cada trabajador y se lo envía solo cuando Julia da el OK desde la app.
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { correoFichaje, esTrimestre, limites, nombreTrimestre, pdfFichajes, repartir, resumen, ultimoTerminado, type FichajeTrimestre, type Jornada } from '../../src/lib/fichajes';
import { URL_APP, destinatarios, enviarCorreo, enviarPush, hayCorreo, ok } from './envios';

const EMPRESA = { empresa: 'LA MONTADA SOUND S.L.', cif: 'B21642913' };
type Ficha = { id: string; nombre: string; dni: string; email: string };
const almacen = (db: SupabaseClient) => db.storage.from('empresa');
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

async function jornadas(db: SupabaseClient, trimestre: string): Promise<Jornada[]> {
  const k = ok(await db.from('stock_enlace').select('url,clave_publica,secreto').eq('id', 1).eq('activo', true).maybeSingle()) as { url: string; clave_publica: string; secreto: string } | null;
  if (!k) throw new Error('La conexión con la app de stock está apagada.');
  const { desde, hasta } = limites(trimestre);
  const r = await fetch(`${k.url}/rest/v1/rpc/time_for_finanzas`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k.clave_publica }, body: JSON.stringify({ p_token: k.secreto, p_from: desde, p_to: hasta }), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) { console.error('fichajes', r.status); throw new Error('La app de stock no ha contestado. Vuelve a intentarlo.'); }
  return await r.json() as Jornada[];
}

/** Prepara los PDF. `soloNuevos`: la tarea automática no rehace los que ya están; a mano se rehacen los no enviados. */
export async function preparar(db: SupabaseClient, trimestre: string, hoy: string, soloNuevos = false, traer = jornadas) {
  if (!esTrimestre(trimestre) || trimestre > ultimoTerminado(hoy)) throw new Error('Ese trimestre todavía no ha terminado.');
  const [js, ts, ya] = await Promise.all([traer(db, trimestre), db.from('trabajadores').select('id,nombre,dni,email').then(ok) as Promise<Ficha[]>, db.from('fichajes_trimestre').select('*').eq('trimestre', trimestre).then(ok) as Promise<FichajeTrimestre[]>]);
  const { conFicha, sinFicha } = repartir(js, ts), hechos: string[] = [];
  for (const { t, jornadas: suyas } of conFicha) {
    const previo = ya.find((f) => f.trabajador_id === t.id), r = resumen(suyas);
    if (previo && (soloNuevos || previo.enviado_en)) continue;
    if (!r.jornadas && !r.abiertas) continue;
    const pdf = Buffer.from(pdfFichajes({ nombre: t.nombre, dni: t.dni, ...EMPRESA }, trimestre, suyas).output('arraybuffer'));
    const id = randomUUID(), storage_path = `trabajadores/${id}/archivo.pdf`;
    const up = await almacen(db).upload(storage_path, pdf, { contentType: 'application/pdf', upsert: false });
    if (up.error) throw new Error('No se ha podido guardar el PDF.');
    try {
      ok(await db.from('empresa_documentos').insert({ id, trabajador_id: t.id, categoria: 'Fichajes', nombre: `Fichajes ${trimestre} ${t.nombre}.pdf`, storage_path, tamano: pdf.length, subido_por: null }));
      ok(await db.from('fichajes_trimestre').upsert({ trabajador_id: t.id, trimestre, documento_id: id, ...r, preparado_en: new Date().toISOString() }, { onConflict: 'trabajador_id,trimestre' }));
    } catch (e) { await db.from('empresa_documentos').delete().eq('id', id); await almacen(db).remove([storage_path]); throw e; }
    // El borrador anterior ya no vale: se sustituye.
    if (previo?.documento_id) { const v = ok(await db.from('empresa_documentos').delete().eq('id', previo.documento_id).select('storage_path')) as { storage_path: string }[]; if (v.length) await almacen(db).remove(v.map((x) => x.storage_path)); }
    hechos.push(t.nombre);
  }
  return { trimestre, preparados: hechos, sinFicha };
}

/** Los primeros 20 días tras cerrar el trimestre: prepara lo que falte y avisa a Julia una vez. No manda nada a nadie más. */
export async function prepararAutomatico(db: SupabaseClient, hoy: string, traer = jornadas) {
  if (Number(hoy.slice(8, 10)) > 20 || ![1, 4, 7, 10].includes(Number(hoy.slice(5, 7)))) return null;
  const r = await preparar(db, ultimoTerminado(hoy), hoy, true, traer);
  if (r.preparados.length) {
    const j = (await destinatarios(db)).find((g) => g.nombre === 'Julia'), ruta = '/lineas/montada-sound/trabajadores', titulo = 'Fichajes listos para enviar', texto = `${nombreTrimestre(r.trimestre)}: ${r.preparados.join(', ')}. Revísalos y dale a Enviar.`;
    if (j?.usuario) await enviarPush(db, j.usuario, { title: titulo, body: texto, url: ruta });
    if (j?.email) await enviarCorreo(j.email, { asunto: titulo, html: `<p>${texto.replace(/[&<>]/g, (c) => ESC[c])}</p><p><a href="${URL_APP}${ruta}">Abrir Trabajadores</a></p>`, de: 'La Montada Sound' });
  }
  return r;
}

export async function enviar(db: SupabaseClient, id: string, usuario: string, repetir = false, mandar = enviarCorreo) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, texto: 'No se ha encontrado ese fichaje.' };
  const f = ok(await db.from('fichajes_trimestre').select('*').eq('id', id).maybeSingle()) as FichajeTrimestre | null;
  if (!f?.documento_id) return { ok: false, texto: 'El PDF ya no está. Vuelve a prepararlo.' };
  if (f.enviado_en && !repetir) return { ok: false, texto: 'Ya estaba enviado.' };
  const t = ok(await db.from('trabajadores').select('id,nombre,dni,email').eq('id', f.trabajador_id).single()) as Ficha, para = t.email.trim();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(para)) return { ok: false, texto: `Falta el correo de ${t.nombre}. Ponlo en su ficha.` };
  if (mandar === enviarCorreo && !hayCorreo()) return { ok: false, texto: 'El correo de la app no está configurado.' };
  const doc = ok(await db.from('empresa_documentos').select('nombre,storage_path').eq('id', f.documento_id).single()) as { nombre: string; storage_path: string };
  const pdf = await almacen(db).download(doc.storage_path);
  if (pdf.error || !pdf.data) return { ok: false, texto: 'No se ha podido abrir el PDF.' };
  // Se marca antes de mandar: dos toques seguidos no envían dos correos.
  let q = db.from('fichajes_trimestre').update({ enviado_en: new Date().toISOString(), enviado_a: para }).eq('id', id);
  q = f.enviado_en ? q.eq('enviado_en', f.enviado_en) : q.is('enviado_en', null);
  if (!(ok(await q.select('id')) as unknown[]).length) return { ok: false, texto: 'Ya se estaba enviando.' };
  const c = correoFichaje(t.nombre, f), html = `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:15px;color:#1d1d1f;white-space:pre-line">${c.texto.replace(/[&<>]/g, (x) => ESC[x])}</div>`;
  if (!await mandar(para, { asunto: c.asunto, texto: c.texto, html, de: 'La Montada Sound', adjuntos: [{ filename: doc.nombre, content: Buffer.from(await pdf.data.arrayBuffer()), contentType: 'application/pdf' }] })) {
    await db.from('fichajes_trimestre').update({ enviado_en: f.enviado_en, enviado_a: f.enviado_a }).eq('id', id);
    return { ok: false, texto: 'No se ha podido enviar. Vuelve a intentarlo.' };
  }
  await db.from('mcp_auditoria').insert({ user_id: usuario, via: 'App', herramienta: 'fichajes_enviar', entidad: 'trabajador', entidad_id: t.id, antes: null, despues: { trabajador: t.nombre, trimestre: f.trimestre } });
  return { ok: true, texto: `Enviado a ${para}.` };
}
