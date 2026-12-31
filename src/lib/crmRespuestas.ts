// Primera respuesta a un lead, según lo que pide. Solo se prepara: la envía una persona.
// Solo dice que hay disponibilidad si se ha mirado y ese día no hay ningún evento. Nunca da precios.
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

const nombrePila = (n: string) => { const x = n.trim().split(/\s+/)[0]; return x === x.toLowerCase() || (x.length > 2 && x === x.toUpperCase()) ? x.charAt(0).toUpperCase() + x.slice(1).toLowerCase() : x; };

/** ¿Está libre ese día? Sin fecha, con fecha pasada o sin poder ver los eventos, no se sabe. */
export function fechaLibre(fecha: string | null | undefined, eventos: { fecha: string; fin?: string; estado?: string }[] | null, hoy: string): boolean | undefined {
  if (!fecha || fecha < hoy || !eventos) return undefined;
  return !eventos.some((e) => e.fecha.slice(0, 10) <= fecha.slice(0, 10) && (e.fin || e.fecha.slice(0, 10)) >= fecha.slice(0, 10) && e.estado !== 'cancelado' && e.estado !== 'presupuesto');
}

export function respuestaPreparada(l: Datos, caso: Caso = casoDe(l), libre?: boolean): string {
  const nombre = /^sin nombre/i.test(l.nombre.trim()) ? '' : nombrePila(l.nombre), quien = l.contacto?.trim() || 'Rodrigo';
  const intro: Record<Caso, string> = {
    boda: '¡Enhorabuena por la boda! Gracias por pensar en nosotros.',
    casino: 'Gracias por pensar en nosotros para el casino.',
    instalacion: 'Gracias por pensar en nosotros para la instalación.',
    alquiler: 'Gracias por pensar en nosotros para el alquiler.',
    evento: 'Gracias por pensar en nosotros para tu evento.',
  };
  const dia = l.fecha_evento ? `${fechaLarga(l.fecha_evento)}${l.zona?.trim() ? ` en ${l.zona.trim()}` : ''}` : '';
  const fecha = caso === 'instalacion' ? '¿Nos cuentas cómo es el espacio y qué necesitas?'
    : !dia ? '¿Qué fecha tenéis pensada? Así miramos la disponibilidad.'
      : libre ? `Para el ${dia} tenemos disponibilidad.` : `Estamos mirando la disponibilidad para el ${dia}.`;
  return `¡Hola${nombre ? `, ${nombre}` : ''}! Soy ${quien}, de La Montada Sound, la empresa de producción audiovisual y animación. Te escribo porque hemos recibido tu solicitud.\n\n${intro[caso]} ${fecha}\n\n¿Te viene bien una llamada corta para contarnos lo que buscas y prepararte una propuesta? Dinos qué día y a qué hora te va mejor. 😊`;
}
/** Teléfono para WhatsApp: solo cifras, con el 34 si es español. */
export const telWhatsApp = (t: string) => { const n = t.replace(/\D/g, '').replace(/^00/, ''); return /^[6-9]\d{8}$/.test(n) ? `34${n}` : n.length >= 10 ? n : ''; };
export const enlaceWhatsApp = (t: string, texto: string) => `https://wa.me/${telWhatsApp(t)}?text=${encodeURIComponent(texto)}`;
export const enlaceCorreo = (email: string, texto: string) => `mailto:${email.trim()}?subject=${encodeURIComponent('Tu solicitud a La Montada')}&body=${encodeURIComponent(texto)}`;
