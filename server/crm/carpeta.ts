// Lee la bandeja de entrada y la carpeta «Ventas» de info@ (Hostinger, IMAP) y pasa los correos nuevos al CRM.
// Solo lectura: no borra, no mueve y no marca nada como leído. Al mover un correo a la carpeta,
// el servidor le da un número (UID) mayor que los anteriores: con el último número leído se sabe
// qué es nuevo, aunque el correo se recibiera días antes.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { createHash } from 'node:crypto';
import type { CorreoEntrante } from '../../src/lib/crmEntrada';

export const ENTRADA = 'INBOX';
/** La carpeta donde se apartan los clientes: la primera que exista con uno de estos nombres. */
export const carpetaClientes = (nombres: string[]) => ['ventas', 'leads', 'lead', 'venta'].map((n) => nombres.find((x) => x.trim().toLowerCase() === n)).find(Boolean) ?? null;
export const FALLO_CLAVE = 'El buzón no acepta el usuario o la contraseña.';
const BUZON = { usuario: (process.env.CORREO_USUARIO ?? '').trim(), clave: (process.env.CORREO_CLAVE ?? '').trim(), servidor: process.env.CORREO_IMAP || 'imap.hostinger.com' };
export const hayBuzon = () => !!BUZON.usuario && !!BUZON.clave;
/** Bastan para el texto del correo; los adjuntos grandes se cortan. */
const MAX_BYTES = 3_000_000;

export interface Marca { validez: string; uid: number }
export interface Buzon {
  validez: string; siguiente: number; total: number;
  /** Números de correo desde `uid` (incluido). */
  desdeUid(uid: number): Promise<number[]>;
  desdeFecha(f: Date): Promise<number[]>;
  leer(uid: number): Promise<CorreoEntrante | null>;
}

/** Correo en bruto → correo del CRM. */
export async function leerBruto(bruto: Buffer, llegada: Date): Promise<CorreoEntrante> {
  const p = await simpleParser(bruto, { skipImageLinks: true });
  const cabeceras: Record<string, string> = {};
  for (const h of p.headerLines) { const i = h.line.indexOf(':'); cabeceras[h.key] ??= h.line.slice(i + 1).replace(/\s+/g, ' ').trim(); }
  const de = p.from?.value[0], texto = p.text ?? '';
  return {
    messageId: (p.messageId ?? '').trim().replace(/^<|>$/g, '') || `sin-id-${createHash('sha256').update(`${de?.address}|${p.subject}|${texto || p.html}`).digest('hex').slice(0, 32)}`,
    de: (de?.address ?? '').toLowerCase(), deNombre: de?.name ?? '', para: '', asunto: p.subject ?? '', texto, html: p.html || '', cabeceras,
    adjuntos: p.attachments.filter((a) => !a.related).map((a) => ({ nombre: a.filename ?? 'adjunto', tipo: a.contentType, tam: a.size })), recibido: llegada.toISOString(),
  };
}

/** Entra en el buzón y deja abrir carpetas (siempre en solo lectura). Cierra al terminar. */
export async function conBuzon<T>(f: (abrir: <R>(carpeta: string, g: (b: Buzon) => Promise<R>) => Promise<R>, carpetas: string[]) => Promise<T>): Promise<T> {
  const c = new ImapFlow({ host: BUZON.servidor, port: 993, secure: true, auth: { user: BUZON.usuario, pass: BUZON.clave }, logger: false, connectionTimeout: 10_000, greetingTimeout: 8_000, socketTimeout: 25_000 });
  c.on('error', () => { /* el fallo llega por la promesa de la orden en curso */ });
  try { await c.connect(); } catch (e) { throw new Error((e as { authenticationFailed?: boolean }).authenticationFailed ? FALLO_CLAVE : 'No se ha podido conectar con el buzón.', { cause: e }); }
  try {
    const cajas = await c.list();
    return await f(async (carpeta, g) => {
    const caja = cajas.find((x) => [x.path, x.name].some((n) => n.trim().toLowerCase() === carpeta.toLowerCase()));
    if (!caja) throw new Error(`No hay ninguna carpeta «${carpeta}» en el buzón.`);
    const cerrojo = await c.getMailboxLock(caja.path, { readOnly: true });
    try {
      const m = c.mailbox; if (!m) throw new Error('No se ha podido abrir la carpeta.');
      return await g({
        validez: String(m.uidValidity), siguiente: m.uidNext, total: m.exists,
        desdeUid: async (uid) => (await c.search({ uid: `${uid}:*` }, { uid: true })) || [],
        desdeFecha: async (d) => (await c.search({ since: d }, { uid: true })) || [],
        leer: async (uid) => {
          const x = await c.fetchOne(String(uid), { source: { maxLength: MAX_BYTES }, internalDate: true }, { uid: true });
          return x && x.source ? leerBruto(x.source, new Date(x.internalDate ?? Date.now())) : null;
        },
      });
    } finally { cerrojo.release(); }
    }, cajas.map((x) => x.name));
  } finally { await c.logout().catch(() => c.close()); }
}

export interface Pasada { marca: Marca; primera: boolean; /** false si se acabó el tiempo y quedan correos. */ terminado: boolean; resultados: string[] }
/**
 * Pasa los correos nuevos por `procesar`, del más antiguo al más nuevo. La primera vez solo apunta
 * dónde empezar: lo que ya estaba en la carpeta no entra. `guardar` se llama tras cada correo, así
 * que si algo falla a medias se sigue por donde iba.
 */
export async function leerNuevos(b: Buzon, marca: Marca | null, desde: Date, procesar: (c: CorreoEntrante) => Promise<string>, guardar: (m: Marca) => Promise<void>, quedaTiempo: () => boolean = () => true): Promise<Pasada> {
  if (!marca) { const m = { validez: b.validez, uid: b.siguiente - 1 }; await guardar(m); return { marca: m, primera: true, terminado: true, resultados: [] }; }
  // Si el servidor renumera la carpeta, se repasa por fecha; los repetidos se descartan por Message-ID.
  const misma = b.validez === marca.validez;
  // «n:*» devuelve siempre el último correo aunque sea anterior a n: se filtra.
  const uids = (misma ? (await b.desdeUid(marca.uid + 1)).filter((u) => u > marca.uid) : await b.desdeFecha(desde)).sort((x, y) => x - y);
  let m: Marca = misma ? marca : { validez: b.validez, uid: 0 };
  const resultados: string[] = [];
  for (const uid of uids) {
    if (!quedaTiempo()) return { marca: m, primera: false, terminado: false, resultados };
    const c = await b.leer(uid);
    if (c?.de) resultados.push(await procesar(c));
    m = { validez: b.validez, uid }; await guardar(m);
  }
  if (!misma && !uids.length) { m = { validez: b.validez, uid: b.siguiente - 1 }; await guardar(m); }
  return { marca: m, primera: false, terminado: true, resultados };
}
