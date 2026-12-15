// Textos de los avisos del CRM. Los correos no llevan el nombre del lead (se
// queda guardado en el buzón aunque luego se borre de la app): solo su número.
import { diasSinEscribir, nombreLead } from '../../src/lib/crm';
import type { Lead } from '../../src/lib/soundLeads';

export interface Paquete { persona: string; volver: Lead[]; preavisar: { lead: Lead; fecha: string }[]; ghosting: Lead[]; lunes: boolean }
const dia = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const referencia = (l: Lead) => `Lead #${l.numero ?? '¿?'} · ${l.canal || 'sin canal'}${l.fecha_evento ? ` · evento ${dia(l.fecha_evento)}` : ''}`;
export const vacio = (p: Paquete) => !p.volver.length && !p.preavisar.length && !p.ghosting.length;

export function titulo(p: Paquete): string {
  if (p.lunes && p.volver.length) return `Esta semana: ${p.volver.length} ${p.volver.length === 1 ? 'lead' : 'leads'} a los que volver a escribir`;
  if (p.volver.length === 1) return `Volver a escribir a ${nombreLead(p.volver[0])}`;
  if (p.volver.length) return `Volver a escribir a ${p.volver.length} leads`;
  if (p.preavisar.length) return `En 3 días se borran los datos de ${p.preavisar.length} ${p.preavisar.length === 1 ? 'lead' : 'leads'}`;
  return `${p.ghosting.length} ${p.ghosting.length === 1 ? 'lead pasa' : 'leads pasan'} a Perdido – Ghosting`;
}
export function push(p: Paquete, url: string) {
  const l = p.volver.slice(0, 4).map(nombreLead).join(', ');
  const partes = [p.volver.length > 1 ? `${l}${p.volver.length > 4 ? '…' : ''}` : p.volver.length === 1 ? `Último contacto hace más de una semana.` : '', p.preavisar.length && p.volver.length ? `${p.preavisar.length} con borrado en 3 días.` : ''];
  return { title: titulo(p), body: partes.filter(Boolean).join(' ') || 'Ábrelo en el CRM.', url };
}
export function correo(p: Paquete, url: string, hoy: string) {
  const lista = (t: string, xs: string[]) => (xs.length ? `<h3 style="margin:20px 0 6px;font-size:15px">${t}</h3><ul style="margin:0;padding-left:18px;line-height:1.7">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  // El asunto tampoco lleva el nombre.
  const asunto = p.volver.length === 1 && !p.lunes ? `Volver a escribir a Lead #${p.volver[0].numero ?? ''}` : titulo(p);
  return { asunto: `CRM La Montada · ${asunto}`, html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:14px;color:#1d1d1f;max-width:560px"><p>Hola, ${esc(p.persona)}:</p>${
    lista('Volver a escribir', p.volver.map((l) => `${referencia(l)} — ${diasSinEscribir(l, hoy)} días sin escribirle`))}${
    lista('Se borran sus datos personales', p.preavisar.map((x) => `${referencia(x.lead)} — el ${dia(x.fecha)}. Puedes mantenerlos 30 días más desde el CRM.`))}${
    lista('Han pasado a «Perdido – Ghosting»', p.ghosting.map((l) => `${referencia(l)} — 30 días sin respuesta`))}<p style="margin-top:22px"><a href="${url}" style="background:#4b3836;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Abrir el CRM</a></p></div>` };
}
