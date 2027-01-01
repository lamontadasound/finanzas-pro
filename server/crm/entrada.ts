// Entrada de leads por correo: cada pocos minutos se leen la bandeja de entrada y «Ventas» (carpeta.ts).
// Aquí se decide qué es cada correo y se crea o actualiza el lead.
// La base de datos va detrás de `Repo` para poder probarlo todo con datos inventados.
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  cabecera, camposRevisar, claveTelefono, datosSinIA, detectarCanal, enMadrid, esNuestro, motivoIgnorar, noEsSolicitud, normalizarEmail, pareceCliente, soloDelCliente, textoDe, unirDatos,
  type Adjunto, type CanalEntrada, type CorreoEntrante, type DatosLead,
} from '../../src/lib/crmEntrada';
import { reabrir } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';
import { errorIA, type LecturaIA, type LeerConIA } from './ia';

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
const SIN_IA = 'No parece un cliente. Si lo es, muévelo a «Leads» o pulsa «Reprocesar».';
const RUTA_CRM = '/lineas/montada-sound/crm';
const nombreDe = (l: Pick<Lead, 'nombre' | 'numero' | 'anonimizado_en'>) => (l.anonimizado_en || !l.nombre ? `Lead #${l.numero ?? ''}` : l.nombre);

/**
 * Procesa un correo. Nunca lanza por culpa del contenido: cualquier fallo deja el correo en «error»
 * para reprocesarlo. `reprocesar` vuelve a pasar un correo ya guardado (Message-ID repetido).
 * `carpeta`: lo ha puesto alguien en «Ventas», así que es un cliente. Solo se ignora lo escrito por
 * nosotros, y si la IA falta o falla se crea el lead igual, con lo leído marcado en «Revisar».
 * `entrada`: viene de la bandeja de entrada, donde llega de todo. Sin IA solo entran los formularios
 * conocidos (Bodas.net, web, anuncios de Meta) y quien ya es un lead; el resto espera en «Correos».
 */
export async function procesar(repo: Repo, correo: CorreoEntrante, ia: LeerConIA | null, opciones: { reprocesar?: boolean; carpeta?: boolean; entrada?: boolean } = {}): Promise<Salida> {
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
    const ign = !opciones.carpeta ? motivoIgnorar(correo, canal, cfg.ignorar) : esNuestro(correo.de, canal) ? { motivo: 'Correo nuestro (no es un cliente)' } : null;
    if (ign) return await terminar({ resultado: 'ignorado', motivo: ign.motivo, canal });
    const aviso = opciones.carpeta ? null : noEsSolicitud(correo, canal);
    if (aviso) return await terminar({ resultado: 'ignorado', motivo: aviso, canal });
    const { fecha: hoy, hora } = enMadrid(correo.recibido);
    const texto = opciones.carpeta && !FORMATO_FIJO.includes(canal) ? soloDelCliente(textoDe(correo), correo.asunto) : textoDe(correo);
    const reglas = datosSinIA({ ...correo, texto, html: '' }, canal, hoy);
    let datos = reglas, dudosos: string[] = [];
    if (!FORMATO_FIJO.includes(canal)) {
      const conocido = !!opciones.entrada && (canal === 'Meta (anuncios)' || (await repo.leadsDelContacto(normalizarEmail(reglas.email), '')).some((l) => !l.anonimizado_en));
      const sinDuda = opciones.carpeta || conocido;
      const parece = !!opciones.entrada && pareceCliente(correo.asunto, soloDelCliente(textoDe(correo), correo.asunto));
      if (!ia && opciones.entrada && !conocido && !parece) return await terminar({ resultado: 'ignorado', motivo: SIN_IA, canal, datos: reglas });
      if (!ia && !sinDuda && !parece) return await terminar({ resultado: 'error', motivo: 'Error – reprocesar: la IA no está configurada (falta ANTHROPIC_API_KEY).', canal, datos: reglas });
      let lectura: LecturaIA | null = null;
      try { lectura = ia && await ia({ de: correo.de, asunto: correo.asunto, texto }, hoy); }
      catch (e) { if (!sinDuda && !parece) return await terminar({ resultado: 'error', motivo: `Error – reprocesar: ${errorIA(e)}`, canal, datos: reglas }); }
      // En la bandeja de entrada, una respuesta de quien no es un lead tampoco es un lead nuevo.
      if (opciones.entrada && !conocido && /^\s*re\s*:/i.test(correo.asunto)) return await terminar({ resultado: 'ignorado', motivo: SIN_IA, canal, datos: reglas });
      if (lectura && !lectura.esCliente && !sinDuda) return await terminar({ resultado: 'ignorado', motivo: `No es un cliente: ${lectura.motivoNoCliente || 'sin motivo'}`, canal });
      if (lectura) { datos = unirDatos(reglas, lectura.datos); dudosos = lectura.dudosos; }
      // Sin IA: lo sacado por reglas de un correo libre hay que mirarlo.
      else dudosos = [reglas.nombre && 'nombre', reglas.telefono && 'telefono', reglas.fechaEvento && 'fecha_evento', reglas.servicios.length && 'servicios', 'zona'].filter((x): x is string => !!x);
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
      origen: 'correo', correo_id: fila.id, revisar, en_revision: cfg.modo_revision,
      // Si el correo ya tiene horas (se movió tarde a «Ventas»), el primer aviso es a las 10:00 del día siguiente.
      aviso_contacto: Date.now() - Date.parse(correo.recibido) > 2 * 3_600_000 ? 1 : 0, cliente_escribio_en: correo.recibido,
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

// ── Seguridad ────────────────────────────────────────────────────────────────
const igual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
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
