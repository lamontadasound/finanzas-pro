// Entrada de leads por correo: Hostinger reenvía cada correo al servicio de entrada, que llama a
// /api/crm?ruta=entrada. Aquí se decide qué es cada correo y se crea o actualiza el lead.
// La base de datos va detrás de `Repo` para poder probarlo todo con datos inventados.
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  cabecera, camposRevisar, claveTelefono, datosSinIA, detectarCanal, enMadrid, motivoIgnorar, normalizarEmail, textoDe, unirDatos,
  type Adjunto, type CanalEntrada, type CorreoEntrante, type DatosLead,
} from '../../src/lib/crmEntrada';
import { reabrir } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';
import { errorIA, type LeerConIA } from './ia';

export type Resultado = 'lead_creado' | 'actividad' | 'ignorado' | 'error' | 'prueba';
export interface FilaCorreo {
  id: string; message_id: string; recibido_en: string; de: string; de_nombre: string; asunto: string; texto: string; adjuntos: Adjunto[]; cabeceras: Record<string, string>;
  canal: string | null; resultado: Resultado | 'pendiente'; motivo: string; lead_id: string | null; datos: unknown; intentos: number;
}
export interface Config { automatico: boolean; modo_revision: boolean; responsables: string[]; ignorar: string[] }
export interface Aviso { personas: string[] | 'todos'; titulo: string; cuerpo: string; url: string }
export interface Repo {
  config(): Promise<Config>;
  /** Guarda el correo. Si ya existía ese Message-ID devuelve la fila guardada y `nuevo: false`. */
  guardarCorreo(c: Omit<FilaCorreo, 'id' | 'resultado' | 'motivo' | 'lead_id' | 'datos' | 'intentos' | 'canal'>): Promise<{ fila: FilaCorreo; nuevo: boolean }>;
  actualizarCorreo(id: string, cambio: Partial<FilaCorreo> & { procesado_en?: string }): Promise<void>;
  leadsDelContacto(email: string, tel9: string): Promise<Lead[]>;
  crearLead(l: Partial<Lead>): Promise<Lead>;
  actualizarLead(id: string, cambio: Partial<Lead>): Promise<void>;
  actividad(a: { lead_id: string; tipo: 'correo_entrante' | 'asignado' | 'estado'; texto: string; correo_id: string | null }): Promise<void>;
  turno(): Promise<string | null>;
  auditar(herramienta: string, leadId: string, antes: object | null, despues: object): Promise<void>;
  avisar(a: Aviso): Promise<void>;
}
export interface Salida { resultado: Resultado | 'duplicado'; motivo: string; correoId: string; leadId?: string; canal?: CanalEntrada; datos?: DatosLead; revisar?: string[] }

/** Cabeceras que se guardan (para reprocesar igual): las que dicen si es masivo, automático o spam. */
const UTILES = ['list-unsubscribe', 'list-id', 'precedence', 'auto-submitted', 'x-spam-flag', 'x-spam-status', 'reply-to', 'date'];
export const cabecerasUtiles = (c: Pick<CorreoEntrante, 'cabeceras'>) => Object.fromEntries(UTILES.map((k) => [k, cabecera(c, k)]).filter(([, v]) => v).map(([k, v]) => [k, v.slice(0, 300)]));
/** Correo guardado → correo para volver a procesarlo («Reprocesar»). */
export const deFila = (f: FilaCorreo): CorreoEntrante => ({ messageId: f.message_id, de: f.de, deNombre: f.de_nombre, para: '', asunto: f.asunto, texto: f.texto, html: '', cabeceras: f.cabeceras ?? {}, adjuntos: f.adjuntos ?? [], recibido: f.recibido_en });
const FORMATO_FIJO: CanalEntrada[] = ['Bodas.net', 'Web'];
const RUTA_CRM = '/lineas/montada-sound/crm';
const nombreDe = (l: Pick<Lead, 'nombre' | 'numero' | 'anonimizado_en'>) => (l.anonimizado_en || !l.nombre ? `Lead #${l.numero ?? ''}` : l.nombre);

/**
 * Procesa un correo. Nunca lanza por culpa del contenido: cualquier fallo deja el correo en «error»
 * para reprocesarlo. `reprocesar` vuelve a pasar un correo ya guardado (Message-ID repetido).
 */
export async function procesar(repo: Repo, correo: CorreoEntrante, ia: LeerConIA | null, opciones: { reprocesar?: boolean } = {}): Promise<Salida> {
  const { fila, nuevo } = await repo.guardarCorreo({
    message_id: correo.messageId, recibido_en: correo.recibido, de: correo.de.toLowerCase(), de_nombre: correo.deNombre, asunto: correo.asunto.slice(0, 500),
    texto: textoDe(correo).slice(0, 20_000), adjuntos: correo.adjuntos, cabeceras: cabecerasUtiles(correo),
  });
  // El mismo correo dos veces: solo se procesa una (salvo «Reprocesar» de un correo con error o pendiente).
  if (!nuevo && !(opciones.reprocesar && (fila.resultado === 'error' || fila.resultado === 'pendiente' || fila.resultado === 'ignorado')))
    return { resultado: 'duplicado', motivo: 'Este correo ya se había recibido (mismo Message-ID).', correoId: fila.id, leadId: fila.lead_id ?? undefined };
  const terminar = async (s: Omit<Salida, 'correoId'>) => {
    await repo.actualizarCorreo(fila.id, { resultado: s.resultado as Resultado, motivo: s.motivo, lead_id: s.leadId ?? null, canal: s.canal ?? null, datos: s.datos ? { ...s.datos, revisar: s.revisar ?? [] } : null, intentos: fila.intentos + 1, procesado_en: new Date().toISOString() });
    return { ...s, correoId: fila.id };
  };
  try {
    const cfg = await repo.config();
    const canal = detectarCanal(correo);
    const ign = motivoIgnorar(correo, canal, cfg.ignorar);
    if (ign) return await terminar({ resultado: 'ignorado', motivo: ign.motivo, canal });
    const { fecha: hoy, hora } = enMadrid(correo.recibido);
    const reglas = datosSinIA(correo, canal, hoy);
    let datos = reglas, dudosos: string[] = [];
    if (!FORMATO_FIJO.includes(canal)) {
      if (!ia) return await terminar({ resultado: 'error', motivo: 'Error – reprocesar: la IA no está configurada (falta ANTHROPIC_API_KEY).', canal, datos: reglas });
      let lectura;
      try { lectura = await ia({ de: correo.de, asunto: correo.asunto, texto: textoDe(correo) }, hoy); }
      catch (e) { return await terminar({ resultado: 'error', motivo: `Error – reprocesar: ${errorIA(e)}`, canal, datos: reglas }); }
      if (!lectura.esCliente) return await terminar({ resultado: 'ignorado', motivo: `No es un cliente: ${lectura.motivoNoCliente || 'sin motivo'}`, canal });
      datos = unirDatos(reglas, lectura.datos); dudosos = lectura.dudosos;
    }
    const revisar = camposRevisar(datos, dudosos);

    // ¿Ya es un lead? Mismo email o teléfono → se apunta en ese, nunca se duplica.
    const email = normalizarEmail(datos.email), tel = claveTelefono(datos.telefono);
    const previos = email || tel ? await repo.leadsDelContacto(email, tel) : [];
    const previo = previos.filter((l) => !l.anonimizado_en).sort((a, b) => Number(b.estado === 'pendiente') - Number(a.estado === 'pendiente') || (b.fecha ?? '').localeCompare(a.fecha ?? ''))[0];
    if (previo) {
      const reabre = previo.estado === 'cerrado' || previo.estado === 'no_convertido';
      const cambio: Partial<Lead> = { cliente_escribio_en: correo.recibido, ...(reabre ? reabrir(hoy) : {}), ...(!previo.email && email ? { email } : {}), ...(!previo.telefono && datos.telefono ? { telefono: datos.telefono } : {}) };
      await repo.actualizarLead(previo.id, cambio);
      await repo.actividad({ lead_id: previo.id, tipo: 'correo_entrante', texto: `El cliente ha respondido${reabre ? ' (lead reabierto)' : ''}: ${correo.asunto}`.slice(0, 500), correo_id: fila.id });
      await repo.auditar('crm_correo_respuesta', previo.id, reabre ? { estado: previo.estado } : null, { lead: `Lead #${previo.numero}`, correo: 'El cliente ha respondido', ...(reabre && { estado: 'pendiente', reabierto: true }) });
      if (cfg.automatico && !previo.en_revision)
        await repo.avisar({ personas: previo.contacto?.trim() ? [previo.contacto.trim()] : 'todos', titulo: `${nombreDe(previo)} ha vuelto a escribir`, cuerpo: `${reabre ? 'Estaba cerrado y se ha reabierto. ' : ''}${correo.asunto}`.slice(0, 180), url: `${RUTA_CRM}?lead=${previo.id}` });
      return await terminar({ resultado: 'actividad', motivo: reabre ? `Añadido al lead #${previo.numero} y reabierto (estaba ${previo.estado === 'cerrado' ? 'Cerrado' : 'Perdido'}).` : `Añadido al lead #${previo.numero}.`, leadId: previo.id, canal, datos, revisar });
    }

    const responsable = (await repo.turno()) ?? '';
    const nuevoLead = await repo.crearLead({
      nombre: (datos.nombre || `Sin nombre (${canal})`).slice(0, 200), email, telefono: datos.telefono, contacto: responsable, nif: '', direccion: '',
      canal, servicio: datos.tipoEvento || 'sin_clasificar', servicios_ofrecidos: datos.servicios, estado: 'pendiente', motivo: '', notas: datos.mensaje.slice(0, 2000),
      fecha: hoy, hora_entrada: hora, cierre: null, fecha_evento: datos.fechaEvento || null, zona: datos.zona, invitados: datos.invitados,
      origen: 'correo', correo_id: fila.id, revisar, en_revision: cfg.modo_revision, aviso_contacto: 0, cliente_escribio_en: correo.recibido,
    });
    await repo.actividad({ lead_id: nuevoLead.id, tipo: 'correo_entrante', texto: `Lead creado desde un correo (${canal}): ${correo.asunto}`.slice(0, 500), correo_id: fila.id });
    if (responsable) await repo.actividad({ lead_id: nuevoLead.id, tipo: 'asignado', texto: `Asignado por turno a ${responsable}`, correo_id: null });
    await repo.auditar('crm_correo_lead', nuevoLead.id, null, { lead: `Lead #${nuevoLead.numero}`, canal, responsable: responsable || 'Sin asignar', revisar, en_revision: cfg.modo_revision });
    return await terminar({ resultado: 'lead_creado', motivo: `Lead #${nuevoLead.numero} creado${responsable ? ` y asignado a ${responsable}` : ''}${revisar.length ? ' · Revisar' : ''}${cfg.modo_revision ? ' · pendiente de revisar' : ''}.`, leadId: nuevoLead.id, canal, datos, revisar });
  } catch (e) {
    console.error('crm entrada', (e as Error).message);
    return await terminar({ resultado: 'error', motivo: `Error – reprocesar: ${(e as Error).message}`.slice(0, 300) });
  }
}

// ── Lo que manda el servicio de correo ───────────────────────────────────────
const str = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : v == null ? '' : String(v));
/** «Ana Pérez <ana@x.com>» → partes. */
export function separarRemitente(s: string): { email: string; nombre: string } {
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  return m ? { email: m[2].trim().toLowerCase(), nombre: m[1].trim() } : { email: normalizarEmail(s), nombre: '' };
}
/**
 * Convierte el aviso del servicio de entrada en un correo. Admite CloudMailin (JSON normalizado),
 * Postmark (JSON) y Mailgun (formulario). Sin Message-ID se usa una huella del contenido.
 */
export function leerAviso(body: any, ahoraISO: string): CorreoEntrante {
  if (!body || typeof body !== 'object') throw new Error('Cuerpo vacío.');
  let c: CorreoEntrante;
  if (body.envelope && body.headers) { // CloudMailin
    const h = body.headers as Record<string, unknown>, cab = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), str(v)]));
    const r = separarRemitente(cab.from || str(body.envelope.from));
    c = { messageId: cab.message_id || cab['message-id'] || '', de: r.email || str(body.envelope.from).toLowerCase(), deNombre: r.nombre, para: str(body.envelope.to), asunto: cab.subject ?? '', texto: str(body.plain), html: str(body.html), cabeceras: cab,
      adjuntos: (body.attachments ?? []).map((a: any) => ({ nombre: str(a.file_name), tipo: str(a.content_type), tam: Number(a.size) || 0 })), recibido: ahoraISO };
  } else if ('FromFull' in body || 'TextBody' in body || 'MessageID' in body) { // Postmark
    const cab = Object.fromEntries(((body.Headers ?? []) as { Name: string; Value: string }[]).map((x) => [x.Name.toLowerCase(), x.Value]));
    c = { messageId: cab['message-id'] || str(body.MessageID), de: str(body.FromFull?.Email ?? body.From).toLowerCase(), deNombre: str(body.FromFull?.Name ?? body.FromName), para: str(body.OriginalRecipient ?? body.To), asunto: str(body.Subject), texto: str(body.TextBody), html: str(body.HtmlBody), cabeceras: cab,
      adjuntos: (body.Attachments ?? []).map((a: any) => ({ nombre: str(a.Name), tipo: str(a.ContentType), tam: Number(a.ContentLength) || 0 })), recibido: ahoraISO };
  } else if ('body-plain' in body || 'stripped-text' in body || 'sender' in body) { // Mailgun
    let lista: [string, string][] = []; try { lista = JSON.parse(str(body['message-headers'])); } catch { /* sin cabeceras */ }
    const cab = Object.fromEntries(lista.map(([k, v]) => [k.toLowerCase(), v]));
    const r = separarRemitente(str(body.from) || str(body.sender));
    c = { messageId: str(body['Message-Id']) || cab['message-id'] || '', de: r.email || str(body.sender).toLowerCase(), deNombre: r.nombre, para: str(body.recipient), asunto: str(body.subject), texto: str(body['body-plain']), html: str(body['body-html']), cabeceras: cab,
      adjuntos: Array.from({ length: Number(body['attachment-count']) || 0 }, (_, i) => ({ nombre: `adjunto ${i + 1}`, tipo: '', tam: 0 })), recibido: ahoraISO };
  } else throw new Error('Formato de aviso desconocido.');
  if (!c.de) throw new Error('El correo no tiene remitente.');
  c.messageId = c.messageId.trim().replace(/^<|>$/g, '') || `sin-id-${createHmac('sha256', 'crm').update(`${c.de}|${c.asunto}|${c.texto || c.html}`).digest('hex').slice(0, 32)}`;
  const fecha = Date.parse(cabecera(c, 'date'));
  if (Number.isFinite(fecha) && Math.abs(fecha - Date.parse(ahoraISO)) < 3 * 86_400_000) c.recibido = new Date(fecha).toISOString();
  return c;
}

// ── Seguridad ────────────────────────────────────────────────────────────────
const igual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
/** Contraseña de la URL del servicio de entrada (https://crm:SECRETO@…): llega como Basic. */
export function autorizadoBasic(authorization: string, secreto: string): boolean {
  if (!secreto) return false;
  const m = authorization.match(/^Basic\s+(.+)$/i); if (!m) return false;
  const [, clave = ''] = Buffer.from(m[1], 'base64').toString().split(/:(.*)/s);
  return igual(clave, secreto);
}
/** Firma de Mailgun: HMAC-SHA256(timestamp + token) con la clave de firma; caduca a los 10 minutos. */
export function firmaMailgun(body: any, clave: string, ahoraMs: number): boolean {
  const sig = body?.signature && typeof body.signature === 'object' ? body.signature : body;
  const ts = str(sig?.timestamp), token = str(sig?.token), firma = str(sig?.signature);
  if (!clave || !ts || !token || !firma || Math.abs(ahoraMs / 1000 - Number(ts)) > 600) return false;
  return igual(createHmac('sha256', clave).update(ts + token).digest('hex'), firma);
}
/** Enlaces de los botones de los avisos («Sí, contactado», «Sigue en conversación»…): firmados y con caducidad. */
export function firmarAccion(secreto: string, leadId: string, accion: string, caducaMs: number): string {
  const p = Buffer.from(JSON.stringify({ l: leadId, a: accion, e: caducaMs })).toString('base64url');
  return `${p}.${createHmac('sha256', secreto).update(p).digest('base64url')}`;
}
export function leerAccion(secreto: string, t: string, ahoraMs: number): { l: string; a: string } | null {
  const [p, f] = t.split('.'); if (!p || !f || !secreto) return null;
  if (!igual(createHmac('sha256', secreto).update(p).digest('base64url'), f)) return null;
  try { const j = JSON.parse(Buffer.from(p, 'base64url').toString()); return j.e > ahoraMs ? { l: String(j.l), a: String(j.a) } : null; } catch { return null; }
}
