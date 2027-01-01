// Entrada automática de leads por correo: lo que no depende de la base de datos ni de la IA.
// Lo usan el servidor (server/crm) y las pruebas.
import { SERVICIOS_PEDIDOS } from './crm';

export type CanalEntrada = 'Bodas.net' | 'Web' | 'Instagram' | 'Meta (anuncios)' | 'Email' | 'Otro';
export type TipoEvento = 'boda' | 'corporativo' | 'privado' | 'alquiler' | 'otro';
export type Servicio = (typeof SERVICIOS_PEDIDOS)[number];

export interface Adjunto { nombre: string; tipo: string; tam: number }
export interface CorreoEntrante {
  messageId: string; de: string; deNombre: string; para: string; asunto: string;
  texto: string; html: string; cabeceras: Record<string, string>; adjuntos: Adjunto[];
  /** ISO con zona (cuándo llegó). */
  recibido: string;
}
/** Datos de un lead sacados de un correo. Vacío = no se sabe. */
export interface DatosLead {
  nombre: string; telefono: string; email: string; fechaEvento: string; zona: string; invitados: number | null;
  tipoEvento: TipoEvento | ''; servicios: Servicio[]; mensaje: string;
}
export const DATOS_VACIOS: DatosLead = { nombre: '', telefono: '', email: '', fechaEvento: '', zona: '', invitados: null, tipoEvento: '', servicios: [], mensaje: '' };
/** Campos que se marcan «Revisar» si faltan. */
export const CAMPOS_CLAVE = ['nombre', 'telefono', 'fecha_evento', 'servicios'] as const;

// ── Texto ────────────────────────────────────────────────────────────────────
const ENTIDADES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', euro: '€', iexcl: '¡', iquest: '¿' };
/** HTML → texto legible (sin estilos, scripts ni etiquetas). */
export function htmlATexto(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n').replace(/<td[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTIDADES[e] ?? m))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Texto del correo, sin los asteriscos de las negritas («*Nombre:* Ana»). */
export const textoDe = (c: Pick<CorreoEntrante, 'texto' | 'html'>) => (c.texto?.trim() ? c.texto : htmlATexto(c.html ?? '')).replace(/\r\n?/g, '\n').replace(/&zwnj;/g, '').replace(/\*/g, '').trim();
const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const cabecera = (c: Pick<CorreoEntrante, 'cabeceras'>, nombre: string) => {
  const k = nombre.toLowerCase().replace(/_/g, '-');
  for (const [n, v] of Object.entries(c.cabeceras ?? {})) if (n.toLowerCase().replace(/_/g, '-') === k) return Array.isArray(v) ? String(v[0]) : String(v);
  return '';
};

// ── Teléfono y email ─────────────────────────────────────────────────────────
/** Teléfono español en formato +34XXXXXXXXX; los extranjeros con su prefijo. Vacío si no parece un teléfono. */
export function normalizarTelefono(t: string): string {
  const raw = (t ?? '').trim(); if (!raw) return '';
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (/^\+34\d{9}$/.test(d)) return d;
  if (/^34[6789]\d{8}$/.test(d)) return `+${d}`;
  if (/^[6789]\d{8}$/.test(d)) return `+34${d}`;
  if (/^\+\d{8,15}$/.test(d)) return d;
  return '';
}
/** Últimas 9 cifras: para comparar teléfonos escritos de formas distintas. */
export const claveTelefono = (t?: string | null) => { const d = (t ?? '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };
export const normalizarEmail = (e?: string | null) => { const m = (e ?? '').trim().toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/); return m ? m[0] : ''; };
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const TEL_RE = /(?:\+|00)?(?:34[\s.-]?)?[6789](?:[\s.-]?\d){8}/;

// ── Fechas ───────────────────────────────────────────────────────────────────
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const iso = (y: number, m: number, d: number) => {
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d ? f.toISOString().slice(0, 10) : '';
};
/** Primera fecha de evento en el texto. Sin año: la próxima vez que llegue ese día desde `hoy`. */
export function extraerFecha(texto: string, hoy: string): string {
  const t = sinAcentos(texto);
  const sinAnio = (d: number, m: number) => { const y = Number(hoy.slice(0, 4)); const f = iso(y, m, d); return f && f >= hoy ? f : iso(y + 1, m, d); };
  let m = t.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/); if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b/); if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = t.match(new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${MESES.join('|')})(?:\\s*(?:de|del)?\\s*(20\\d{2}))?`));
  if (m) { const mes = MESES.indexOf(m[2]) + 1; return m[3] ? iso(+m[3], mes, +m[1]) : sinAnio(+m[1], mes); }
  m = t.match(new RegExp(`\\b(${MESES_EN.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?`));
  if (m) { const mes = MESES_EN.indexOf(m[1]) + 1; return m[3] ? iso(+m[3], mes, +m[2]) : sinAnio(+m[2], mes); }
  m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MESES_EN.join('|')})(?:,?\\s*(20\\d{2}))?`));
  if (m) { const mes = MESES_EN.indexOf(m[2]) + 1; return m[3] ? iso(+m[3], mes, +m[1]) : sinAnio(+m[1], mes); }
  return '';
}
export function extraerInvitados(texto: string): number | null {
  const m = sinAcentos(texto).match(/(\d{1,5})\s*(?:invitados|personas|pax|asistentes|comensales|guests|people)/) ?? sinAcentos(texto).match(/(?:invitados|personas|asistentes|guests)\s*[:=]?\s*(\d{1,5})/);
  const n = m ? Number(m[1]) : NaN; return Number.isFinite(n) && n > 0 && n < 100000 ? n : null;
}
const PALABRAS_SERVICIO: [Servicio, RegExp][] = [
  ['Casino', /casino|ruleta|blackjack/], ['Instalación', /instalaci/],
  ['Audiovisual', /\bdj\b|disc ?jockey|pinchadiscos|musica para|alquil|rent(al|ar)|\bhire\b|sonoriz|sonido|megafon|microfon|equipo de audio|\bsound\b|\bpa system\b|escenario|tarima|stage|iluminacion|pantallas?\b|audiovisual|\bpack\b/],
];
export function extraerServicios(texto: string): Servicio[] {
  const t = sinAcentos(texto);
  return PALABRAS_SERVICIO.filter(([, re]) => re.test(t)).map(([x]) => x);
}
export function extraerTipo(texto: string): TipoEvento | '' {
  const t = sinAcentos(texto);
  if (/\bboda|wedding|casamos|nos casamos|enlace/.test(t)) return 'boda';
  if (/empresa|corporativ|congreso|feria|convencion|presentacion de producto|team ?building|company|cena de empresa/.test(t)) return 'corporativo';
  if (/cumpleanos|comunion|bautizo|aniversario|fiesta privada|birthday|graduacion|despedida/.test(t)) return 'privado';
  if (/alquil|rental/.test(t)) return 'alquiler';
  return '';
}

// ── Etiquetas «Clave: valor» (formularios y avisos) ─────────────────────────
const ETIQUETAS: [keyof DatosLead | 'apellidos', RegExp][] = [
  ['nombre', /^(nombre( completo)?|full name|name|cliente|novios?|pareja)$/], ['apellidos', /^apellidos?$/],
  ['telefono', /^(telefono|tel|movil|phone( number)?|numero de telefono|whatsapp)$/], ['email', /^(e-?mail|correo( electronico)?)$/],
  ['fechaEvento', /^(fecha( evento| del evento| de la boda| del enlace| prevista)?|event date|date|dia del evento)$/],
  ['zona', /^(lugar|zona|localidad|ubicacion|provincia|comunidad|ciudad|municipio|finca|espacio|lugar de celebracion|lugar del evento|location|venue)$/],
  ['invitados', /^(invitados|n(ume)?ro de invitados|n\.?o de invitados|personas|asistentes|guests)$/],
  ['tipoEvento', /^(tipo( de evento)?|evento|event type)$/], ['mensaje', /^(mensaje|comentarios?|consulta|detalles|message|mas informacion)$/],
];
/** Lee líneas «Clave: valor». El mensaje puede ocupar varias líneas hasta la siguiente etiqueta. */
export function leerEtiquetas(texto: string): Partial<Record<keyof DatosLead | 'apellidos', string>> {
  const out: Partial<Record<keyof DatosLead | 'apellidos', string>> = {};
  let actual: keyof DatosLead | 'apellidos' | null = null;
  for (const linea of texto.split('\n')) {
    const m = linea.match(/^\s*([^:\n]{2,40}?)\s*:\s*(.*)$/);
    const clave = m ? ETIQUETAS.find(([, re]) => re.test(sinAcentos(m[1]).replace(/[*_]/g, '').trim()))?.[0] : undefined;
    if (clave) { actual = clave; if (out[clave] === undefined) out[clave] = m![2].trim(); else actual = null; continue; }
    if (m && sinAcentos(m[1]).match(/^(origen|desde|pagina|articulo|dossier)$/)) { actual = null; continue; }
    if (actual === 'mensaje' && linea.trim()) out.mensaje = `${out.mensaje ? `${out.mensaje}\n` : ''}${linea.trim()}`;
  }
  return out;
}
const limpio = (v?: string) => { const s = (v ?? '').trim(); return /^(sin especificar|—|-|n\/a|no indicado|null)$/i.test(s) ? '' : s; };
/** Datos a partir de las etiquetas, completando con lo que se encuentre en el texto. */
export function datosDeEtiquetas(texto: string, hoy: string): DatosLead {
  const e = leerEtiquetas(texto);
  const nombre = [limpio(e.nombre), limpio(e.apellidos)].filter(Boolean).join(' ');
  const resto = `${limpio(e.tipoEvento)} ${limpio(e.mensaje)}`;
  return {
    nombre, telefono: normalizarTelefono(limpio(e.telefono)) || normalizarTelefono(texto.match(TEL_RE)?.[0] ?? ''),
    email: normalizarEmail(limpio(e.email)), fechaEvento: extraerFecha(limpio(e.fechaEvento), hoy) || (limpio(e.fechaEvento) ? '' : extraerFecha(limpio(e.mensaje), hoy)),
    zona: limpio(e.zona), invitados: extraerInvitados(`${limpio(e.invitados)} invitados`) ?? extraerInvitados(limpio(e.mensaje)),
    tipoEvento: extraerTipo(resto) || (limpio(e.tipoEvento) ? 'otro' : ''), servicios: extraerServicios(`${resto} ${limpio(e.mensaje)}`), mensaje: limpio(e.mensaje),
  };
}

// ── Canal y lo que se ignora ─────────────────────────────────────────────────
export const dominio = (email: string) => email.split('@')[1]?.toLowerCase() ?? '';
const DOMINIOS_PROPIOS = ['lamontada.es', 'lamontadasound.com'];
/** Formularios de www.lamontada.es (los envía nuestro propio correo). */
const ASUNTO_WEB = /^(nueva solicitud|nuevo contacto r[aá]pido|nuevo contacto desde (la web|el blog)|solicitud de presupuesto|contacto desde (el blog|la web))\b/i;
export function detectarCanal(c: Pick<CorreoEntrante, 'de' | 'asunto' | 'texto' | 'html'>): CanalEntrada {
  const de = c.de.toLowerCase(), d = dominio(de), asunto = sinAcentos(c.asunto);
  if (/bodas\.net|zankyou|weddingwire/.test(d) || /bodas\.net/.test(asunto)) return 'Bodas.net';
  if (ASUNTO_WEB.test(c.asunto.trim())) return 'Web';
  if (/instagram\.com$/.test(d) || /instagram/.test(asunto)) return 'Instagram';
  if (/(facebookmail|facebook|meta|metamail)\.com$/.test(d) || /cliente potencial|lead ads|formulario instantaneo|nuevo lead/.test(asunto)) return 'Meta (anuncios)';
  if (/^(no-?reply|noreply|notificaciones?|notifications?|mailer-daemon|postmaster)@/.test(de)) return 'Otro';
  return 'Email';
}
/** Correo escrito por nosotros (los formularios de la web salen de nuestro dominio, pero son clientes). */
export const esNuestro = (de: string, canal: CanalEntrada) => canal === 'Email' && DOMINIOS_PROPIOS.includes(dominio(de.toLowerCase()));
/** Teléfonos de La Montada: aparecen en las respuestas citadas y no son del cliente. */
const TELEFONOS_PROPIOS = ['692311097'];
/** Quita lo citado de correos anteriores y nuestros teléfonos. Un reenvío se deja entero. */
export function soloDelCliente(texto: string, asunto: string): string {
  let t = texto;
  if (!/^\s*(rv|fwd?|reenviado)\s*:/i.test(asunto)) {
    const corte = t.search(/^[ \t>]*(El [^\n]{5,160}(\n(?!El )[^\n]{0,80})?escribi[oó]:|On [^\n]{5,160}(\n(?!On )[^\n]{0,80})?wrote:|-{2,}\s*(Mensaje original|Original Message)|De: [^\n]+\n\s*(Enviado|Fecha|Para)[^\n]*:)/m);
    if (corte > 0 && t.slice(0, corte).trim()) t = t.slice(0, corte);
    const propias = t.split('\n').filter((l) => !/^\s*>/.test(l)).join('\n'); if (propias.trim()) t = propias;
  }
  return t.replace(/(?:(?:\+|00)?34[\s.-]?)?[6789](?:[\s.-]?\d){8}/g, (n) => (TELEFONOS_PROPIOS.includes(claveTelefono(n)) ? '' : n)).trim();
}
export type Ignorado = { motivo: string } | null;
/**
 * Qué correos no son leads: listas y envíos masivos, spam, avisos automáticos, proveedores (lista editable)
 * y nuestro propio correo. Las entradas de la lista: un texto del remitente (dominio o dirección) o «asunto:texto».
 */
export function motivoIgnorar(c: CorreoEntrante, canal: CanalEntrada, lista: string[]): Ignorado {
  const de = c.de.toLowerCase(), asunto = sinAcentos(c.asunto);
  if (/^yes/i.test(cabecera(c, 'X-Spam-Flag')) || /^\s*\*{5,}|\[spam\]|\*\*\*spam/i.test(c.asunto) || /^yes/i.test(cabecera(c, 'X-Spam-Status'))) return { motivo: 'Spam' };
  for (const x of lista.map((s) => s.trim()).filter(Boolean)) {
    const l = sinAcentos(x);
    if (l.startsWith('asunto:')) { if (asunto.includes(l.slice(7).trim())) return { motivo: `Lista de ignorados (asunto «${x.slice(7).trim()}»)` }; }
    else if (de.includes(l)) return { motivo: `Lista de ignorados (remitente «${x}»)` };
  }
  if (canal === 'Bodas.net' || canal === 'Web' || canal === 'Instagram' || canal === 'Meta (anuncios)') return null;
  if (esNuestro(de, canal)) return { motivo: 'Correo nuestro (no es un cliente)' };
  if (cabecera(c, 'List-Unsubscribe') || cabecera(c, 'List-Id') || /^(bulk|list)$/i.test(cabecera(c, 'Precedence')) || /newsletter|boletin|unsubscribe|darse de baja/.test(asunto)) return { motivo: 'Newsletter o envío masivo' };
  if ((cabecera(c, 'Auto-Submitted') && !/^no$/i.test(cabecera(c, 'Auto-Submitted'))) || canal === 'Otro' || /^(respuesta automatica|automatic reply|auto(matic)?[- ]?reply|out of office|fuera de la oficina|delivery status|undeliverable|no se ha podido entregar)/.test(asunto)) return { motivo: 'Notificación automática' };
  return null;
}

/**
 * ¿Es una solicitud nueva? Bodas.net, Instagram y Meta también mandan resúmenes, publicidad y recordatorios.
 * Devuelve el motivo para no crear un lead, o null si puede serlo.
 */
export function noEsSolicitud(c: Pick<CorreoEntrante, 'asunto' | 'texto' | 'html'>, canal: CanalEntrada): string | null {
  const a = sinAcentos(c.asunto), t = sinAcentos(textoDe(c));
  const conDatos = /^\s*(nombre( completo)?|full name)\s*:/m.test(t) && /^\s*(e-?mail|correo( electronico)?|telefono|numero de telefono|phone( number)?)\s*:/m.test(t);
  if (canal === 'Bodas.net') {
    if (/^\W*recuerda\b|recordatorio/.test(a)) return 'Recordatorio de Bodas.net (la solicitud ya llegó antes)';
    return /solicitud|nuevo (mensaje|contacto|lead)|presupuesto|te ha (escrito|contactado)/.test(a) || /se ha puesto en contacto/.test(t) || conDatos ? null : 'Aviso de Bodas.net, no es una solicitud';
  }
  if (canal === 'Meta (anuncios)') return /cliente potencial|nuevo lead|lead ads|formulario/.test(a) || conDatos ? null : 'Aviso de Meta, no es un lead';
  return null;
}
/** Quien vende, busca trabajo, manda música o promociones. */
const NO_PIDE = /factura|nomina|curriculum|\bcv\b|adjunt(o|amos|ado|a) (el |la |vuestr|nuestr|tu )?(presupuesto|catalogo|tarifa|albaran|contrato)|nuestr[oa]s? (catalogo|tarifas|servicios|productos|clientes)|vuestros clientes|ofrecemos|ofrecer(os|te|lo)|colabora(r|mos|cion)|posicionamiento|\bseo\b|hosting|dominio|verifica(r|cion)|codigo de|ofertas|rebajas|webinar|seguimiento de (tu|su) (pedido|envio)|shipment|freelance|busco (trabajo|empleo)|tecnico .{0,40}(disponible|cv)|(disponible|disponibilidad) para trabajar|youtu\.?be|spotify|soundcloud|songwriter|listen to|new (song|track|single|release)|(nueva cancion|nuevo (single|tema))|(escribo|escribimos) por si os|partnership|unsubscribe|darse de baja/;
/** Alguien que pide algo para sí, en primera persona o preguntando. */
const PIDE = /cuanto (cuesta|costaria|cobra|vale|seria|sale|saldria)|(me|nos) (gustaria|interesa|podriais|podeis|puedes)|quisiera|queria(mos)?\b|quer(emos|iendo)|estamos (buscando|organizando|preparando|mirando)|estoy (buscando|organizando|preparando|mirando)|busco|buscamos|necesit(o|amos|aria|ariamos)|nos casamos|me caso|nuestra boda|mi boda|(teneis|tienes|tendriais|hay) (disponib|libre|hueco)|estais (libres|disponibles)|haceis|could you|would like|we are (looking|getting)|i am looking|looking for|getting married|how much/;
const PREGUNTA_PRECIO = /presupuesto|precio|tarifa|disponib|informacion|\binfo\b|cotizacion|\bquote\b|\bprices?\b|contratar/;
/** Sin IA: ¿este correo normal es de alguien nuevo que pide algo para su evento? Si no está claro, no entra: se queda en «Correos». */
export function pareceCliente(asunto: string, texto: string): boolean {
  const t = sinAcentos(`${asunto}\n${texto}`);
  // Una respuesta («Re:») continúa una conversación: no es un lead nuevo.
  if (/^\s*(re|aw|ant)\s*:/i.test(asunto) || NO_PIDE.test(t)) return false;
  const evento = !!extraerTipo(t) || extraerServicios(t).length > 0 || /\bevento|fiesta|celebracion|\bparty\b|\bevent\b/.test(t);
  return evento && (PIDE.test(t) || (PREGUNTA_PRECIO.test(t) && t.length < 600));
}

/** «DANIELA GONZALEZ» → «Daniela Gonzalez». */
const nombrePropio = (n: string) => { const x = n.trim(); return x === x.toUpperCase() ? x.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase()) : x; };
/** Lo sacado sin IA: Bodas.net y la web tienen formato fijo; en el resto sirve de pista. */
export function datosSinIA(c: CorreoEntrante, canal: CanalEntrada, hoy: string): DatosLead {
  const texto = textoDe(c), d = datosDeEtiquetas(texto, hoy);
  if (!d.email && canal !== 'Bodas.net' && canal !== 'Web' && !/(instagram|facebook|meta)/.test(dominio(c.de))) d.email = normalizarEmail(c.de);
  if (!d.email) d.email = normalizarEmail(cabecera(c, 'Reply-To')) && !/bodas\.net/.test(cabecera(c, 'Reply-To')) ? normalizarEmail(cabecera(c, 'Reply-To')) : d.email;
  if (!d.nombre && canal === 'Email') d.nombre = c.deNombre.trim();
  if (!d.telefono) d.telefono = normalizarTelefono(texto.match(TEL_RE)?.[0] ?? '');
  if (!d.email) d.email = canal === 'Bodas.net' ? '' : normalizarEmail(texto.match(EMAIL_RE)?.[0] ?? '');
  if (!d.fechaEvento) { const f = extraerFecha(`${c.asunto}\n${texto}`, hoy); if (f > hoy) d.fechaEvento = f; } // una fecha pasada es la del correo, no la del evento
  if (d.invitados == null) d.invitados = extraerInvitados(texto);
  if (!d.tipoEvento) d.tipoEvento = canal === 'Bodas.net' ? 'boda' : extraerTipo(`${c.asunto} ${texto}`);
  if (!d.servicios.length) d.servicios = extraerServicios(`${c.asunto} ${texto}`);
  if (!d.servicios.length && d.tipoEvento) d.servicios = ['Audiovisual'];
  if (!d.mensaje) d.mensaje = texto.slice(0, 1500);
  if (!d.nombre && canal === 'Bodas.net') d.nombre = nombrePropio(texto.match(/(\p{L}[\p{L}' -]{1,60}?)\s+se ha puesto en contacto/u)?.[1] ?? '');
  // Bodas.net: el nombre suele ir en el asunto («Nueva solicitud de Ana Pérez»).
  if (!d.nombre && canal === 'Bodas.net') d.nombre = c.asunto.match(/(?:de|from)\s+([A-ZÁÉÍÓÚÑ][\p{L}'-]+(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}'-]+){0,3})\s*$/u)?.[1] ?? '';
  return d;
}
/** Une lo de la IA con lo sacado por reglas: manda lo de las etiquetas si existe. */
export function unirDatos(reglas: DatosLead, ia: Partial<DatosLead> | null): DatosLead {
  if (!ia) return reglas;
  const t = normalizarTelefono(ia.telefono ?? ''), e = normalizarEmail(ia.email ?? '');
  return {
    nombre: reglas.nombre || (ia.nombre ?? '').trim(), telefono: reglas.telefono || t, email: reglas.email || e,
    fechaEvento: reglas.fechaEvento || (/^\d{4}-\d{2}-\d{2}$/.test(ia.fechaEvento ?? '') ? ia.fechaEvento! : ''), zona: reglas.zona || (ia.zona ?? '').trim(),
    invitados: reglas.invitados ?? (ia.invitados && ia.invitados > 0 ? Math.round(ia.invitados) : null), tipoEvento: reglas.tipoEvento || ia.tipoEvento || '',
    servicios: [...new Set([...reglas.servicios, ...(ia.servicios ?? []).filter((s): s is Servicio => (SERVICIOS_PEDIDOS as readonly string[]).includes(s))])],
    mensaje: (ia.mensaje ?? '').trim() || reglas.mensaje,
  };
}
/** Qué falta o no está claro: se marca «Revisar». */
export function camposRevisar(d: DatosLead, dudosos: string[] = []): string[] {
  const faltan = [!d.nombre && 'nombre', !d.telefono && !d.email && 'telefono', !d.telefono && d.email && 'telefono', !d.fechaEvento && 'fecha_evento', !d.servicios.length && 'servicios'].filter((x): x is string => !!x);
  return [...new Set([...faltan, ...dudosos.filter((x) => ['nombre', 'telefono', 'email', 'fecha_evento', 'zona', 'invitados', 'tipo_evento', 'servicios'].includes(x))])];
}
export const ETIQUETA_REVISAR: Record<string, string> = { nombre: 'nombre', telefono: 'teléfono', email: 'email', fecha_evento: 'fecha del evento', zona: 'zona', invitados: 'invitados', tipo_evento: 'tipo de evento', servicios: 'qué pide' };

/** Hora y fecha de Madrid de un instante. */
export function enMadrid(instante: string | Date): { fecha: string; hora: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instante)).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}
