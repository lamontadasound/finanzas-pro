// Primera respuesta a un lead, según lo que pide. Solo se prepara: la envía una persona.
// Nunca afirma que la fecha esté libre ni da precios.
import type { Lead } from './soundLeads';

export type Caso = 'boda' | 'casino' | 'instalacion' | 'alquiler' | 'evento';
export const CASOS: Record<Caso, string> = { boda: 'Boda', evento: 'Evento', casino: 'Casino', instalacion: 'Instalación', alquiler: 'Alquiler' };
type Datos = Pick<Lead, 'nombre' | 'servicio' | 'fecha_evento' | 'zona'> & { servicios_ofrecidos?: string[]; contacto?: string };

export function casoDe(l: Datos): Caso {
  const s = l.servicios_ofrecidos ?? [];
  if (s.includes('Instalación')) return 'instalacion';
  if (l.servicio === 'boda') return 'boda';
  if (s.includes('Casino')) return 'casino';
  if (l.servicio === 'alquiler' || (s.length === 1 && s[0] === 'Alquiler')) return 'alquiler';
  return 'evento';
}
const fechaLarga = (f: string) => { const [y, m, d] = f.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }); };

export function respuestaPreparada(l: Datos, caso: Caso = casoDe(l)): string {
  const nombre = /^sin nombre/i.test(l.nombre.trim()) ? '' : l.nombre.trim().split(/\s+/)[0], quien = l.contacto?.trim();
  const saludo = `Hola${nombre ? `, ${nombre}` : ''}. Soy ${quien ? `${quien}, de` : 'del equipo de'} La Montada.`;
  const donde = l.zona?.trim() ? ` en ${l.zona.trim()}` : '', cuando = l.fecha_evento ? ` para el ${fechaLarga(l.fecha_evento)}` : '';
  const intro: Record<Caso, string> = {
    boda: `¡Enhorabuena por la boda! Gracias por pensar en nosotros${cuando}${donde}.`,
    casino: `Gracias por escribirnos por el casino${cuando}${donde}.`,
    instalacion: `Gracias por escribirnos por la instalación${donde}.`,
    alquiler: `Gracias por escribirnos por el alquiler${cuando}${donde}.`,
    evento: `Gracias por escribirnos por tu evento${cuando}${donde}.`,
  };
  const falta = caso === 'instalacion' ? 'Para orientarte bien, ¿nos cuentas cómo es el espacio y qué necesitas?'
    : l.fecha_evento ? 'Estamos mirando la disponibilidad de ese día.' : '¿Qué fecha tenéis pensada? Así miramos la disponibilidad.';
  return `${saludo}\n\n${intro[caso]} ${falta}\n\n¿Te viene bien una llamada corta para contarnos lo que buscas y prepararte una propuesta? Dinos qué día y a qué hora te va mejor.\n\nUn saludo,\n${quien ? `${quien} · ` : ''}La Montada`;
}
/** Teléfono para WhatsApp: solo cifras, con el 34 si es español. */
export const telWhatsApp = (t: string) => { const n = t.replace(/\D/g, '').replace(/^00/, ''); return /^[6-9]\d{8}$/.test(n) ? `34${n}` : n.length >= 10 ? n : ''; };
export const enlaceWhatsApp = (t: string, texto: string) => `https://wa.me/${telWhatsApp(t)}?text=${encodeURIComponent(texto)}`;
export const enlaceCorreo = (email: string, texto: string) => `mailto:${email.trim()}?subject=${encodeURIComponent('Tu solicitud a La Montada')}&body=${encodeURIComponent(texto)}`;
