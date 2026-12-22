// Avisos con hora del CRM (hora de Madrid). Funciones puras: el temporizador (server/crm) decide
// con ellas qué mandar en cada pasada y las pruebas adelantan el reloj.
import type { Lead } from './soundLeads';
import { diasSinEscribir, sumarDias, ultimaActividad } from './crm';
import { diasEntre } from './caja';

/** De 22:00 a 10:00 no sale ningún «sigue sin contactar». */
const HORA_NOCHE = '22:00';
export const HORA_MISMO_DIA = '19:00', HORA_LIMITE_TARDE = '17:00', HORA_MANANA = '10:00', HORA_RESUMEN = '09:00';
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Un momento local de Madrid como texto comparable «AAAA-MM-DD HH:MM». */
export const momento = (fecha: string, hora: string) => `${fecha} ${hora}`;

/** Cuándo toca el primer «¿Has contactado hoy?»: a las 19:00 o 2 horas después si entró más tarde de las 17:00. */
export function primerAviso(l: Pick<Lead, 'fecha' | 'hora_entrada'>): string {
  const h = (l.hora_entrada ?? '09:00').slice(0, 5);
  if (minutos(h) <= minutos(HORA_LIMITE_TARDE)) return momento(l.fecha, HORA_MISMO_DIA);
  const m = minutos(h) + 120;
  return m < 24 * 60 ? momento(l.fecha, hhmm(m)) : momento(sumarDias(l.fecha, 1), hhmm(m - 24 * 60));
}
/** Sin ningún contacto apuntado. */
export const sinContactar = (l: Lead) => l.estado === 'pendiente' && !l.primer_contacto && !l.ultimo_contacto && !l.anonimizado_en;
/** En rojo: sigue sin contactar al día siguiente de entrar, desde las 10:00. */
export const enRojo = (l: Lead, ahora: string) => sinContactar(l) && !l.en_revision && ahora >= momento(sumarDias(l.fecha, 1), HORA_MANANA);

export type TipoAviso = 'mismo_dia' | 'dia_siguiente' | 'julia' | 'siete_dias';
export interface AvisoDebido { tipo: TipoAviso; lead: Lead; /** Nuevo valor de aviso_contacto tras mandarlo. */ nivel?: number }

/**
 * Avisos que tocan ahora (`ahora` = «AAAA-MM-DD HH:MM» de Madrid). `desde`: solo leads que entraron
 * desde que se activó (los antiguos no avisan de golpe). Los que están en revisión no avisan.
 */
export function avisosDebidos(leads: Lead[], ahora: string, desde: string): AvisoDebido[] {
  const out: AvisoDebido[] = [], hoy = ahora.slice(0, 10), hora = ahora.slice(11), deDia = hora >= HORA_MANANA && hora < HORA_NOCHE;
  for (const l of leads) {
    if (l.anonimizado_en || l.en_revision || l.estado !== 'pendiente') continue;
    if (sinContactar(l)) {
      if (l.fecha < desde) continue;
      const n = l.aviso_contacto ?? 0;
      if (n === 0 && ahora >= primerAviso(l)) out.push({ tipo: 'mismo_dia', lead: l, nivel: 1 });
      else if (n === 1 && deDia && ahora >= momento(sumarDias(l.fecha, 1), HORA_MANANA)) out.push({ tipo: 'dia_siguiente', lead: l, nivel: 2 });
      else if (n === 2 && deDia && ahora >= momento(sumarDias(l.fecha, 2), HORA_MANANA)) out.push({ tipo: 'julia', lead: l, nivel: 3 });
      continue;
    }
    // 7 días desde el último contacto, y cada 7 mientras siga pendiente. A las 10:00.
    if (hora >= HORA_MANANA && diasSinEscribir(l, hoy) >= 7 && (!l.ultimo_aviso_en || diasEntre(l.ultimo_aviso_en, hoy) >= 7) && ultimaActividad(l) >= sumarDias(desde, -60))
      out.push({ tipo: 'siete_dias', lead: l });
  }
  return out;
}
export const ETAPAS_LEAD = { conversacion: 'Sigue en conversación', presupuesto: 'Presupuesto enviado', reunion: 'Reunión / visita' } as const;
export type EtapaLead = keyof typeof ETAPAS_LEAD;
/** Texto del estado de un lead pendiente para el aviso de 7 días. */
export const estadoTexto = (l: Lead) => (l.etapa ? ETAPAS_LEAD[l.etapa as EtapaLead].toLowerCase() : 'pendiente');
/** Botón del aviso de 7 días: «Sigue en conversación» y «Presupuesto enviado» vuelven a contar 7 días. */
export const marcarEtapa = (e: EtapaLead, hoy: string): Partial<Lead> => ({ etapa: e, ultimo_aviso_en: hoy, ...(e !== 'reunion' ? { ultimo_contacto: hoy } : {}) });

/** Resumen diario (9:00) de una persona. */
export function resumenDe(leads: Lead[], persona: string, ahora: string, desde: string) {
  const hoy = ahora.slice(0, 10), ayer = sumarDias(hoy, -1), mios = leads.filter((l) => !l.anonimizado_en && !l.en_revision && l.contacto.trim() === persona);
  return {
    nuevos: mios.filter((l) => l.fecha >= ayer),
    sinContactar: mios.filter((l) => sinContactar(l) && l.fecha >= desde && l.fecha < hoy),
    sieteDias: mios.filter((l) => l.estado === 'pendiente' && !sinContactar(l) && diasSinEscribir(l, hoy) >= 7),
  };
}
