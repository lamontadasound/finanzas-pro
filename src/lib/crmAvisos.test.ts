// Recordatorios con hora: se prueban adelantando el reloj (hora de Madrid).
import { describe, expect, it } from 'vitest';
import { avisosDebidos, enRojo, marcarEtapa, primerAviso, resumenDe } from './crmAvisos';
import type { Lead } from './soundLeads';

const lead = (x: Partial<Lead> = {}): Lead => ({ id: 'a', numero: 1, nombre: 'Prueba', email: '', telefono: '', contacto: 'Lola', nif: '', direccion: '', canal: 'Email', servicio: 'boda', estado: 'pendiente', motivo: '', notas: '', fecha: '2026-12-21', hora_entrada: '10:30', cierre: null, aviso_contacto: 0, ...x });
const DESDE = '2026-12-21';
/** Avanza el reloj de 15 en 15 minutos (como el temporizador) y apunta cuándo salta cada aviso. */
function simular(l: Lead, desde: string, hasta: string) {
  const out: string[] = []; let t = Date.parse(`${desde}:00Z`);
  const fin = Date.parse(`${hasta}:00Z`);
  for (; t <= fin; t += 15 * 60_000) {
    const ahora = new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    for (const a of avisosDebidos([l], ahora, DESDE)) {
      out.push(`${a.tipo} ${ahora}`);
      if (a.nivel) l.aviso_contacto = a.nivel; else l.ultimo_aviso_en = ahora.slice(0, 10);
    }
  }
  return out;
}

describe('Recordatorio del mismo día', () => {
  it('Entra por la mañana → 19:00; sin contactar → 10:00 del día siguiente (en rojo); a los 2 días, también a Julia', () => {
    const l = lead();
    expect(primerAviso(l)).toBe('2026-12-21 19:00');
    expect(simular(l, '2026-12-21 10:30', '2026-12-24 12:00')).toEqual(['mismo_dia 2026-12-21 19:00', 'dia_siguiente 2026-12-22 10:00', 'julia 2026-12-23 10:00']);
    expect(enRojo(l, '2026-12-22 09:45')).toBe(false);
    expect(enRojo(l, '2026-12-22 10:00')).toBe(true);
  });
  it('Entra más tarde de las 17:00 → 2 horas después (y si pasa de medianoche, al día siguiente)', () => {
    expect(primerAviso(lead({ hora_entrada: '17:00' }))).toBe('2026-12-21 19:00');
    expect(primerAviso(lead({ hora_entrada: '18:20' }))).toBe('2026-12-21 20:20');
    expect(primerAviso(lead({ hora_entrada: '23:10' }))).toBe('2026-12-22 01:10');
    expect(simular(lead({ hora_entrada: '18:20' }), '2026-12-21 18:20', '2026-12-21 23:59')).toEqual(['mismo_dia 2026-12-21 20:20']);
  });
  it('Leído de la carpeta a las 22:00 → primer aviso a las 10:00 del día siguiente, nunca de noche', () => {
    expect(simular(lead({ aviso_contacto: 1 }), '2026-12-21 22:00', '2026-12-23 12:00')).toEqual(['dia_siguiente 2026-12-22 10:00', 'julia 2026-12-23 10:00']);
    // Recibido hace días y movido hoy: tampoco avisa a las 22:15.
    expect(simular(lead({ aviso_contacto: 1 }), '2026-12-24 22:00', '2026-12-25 10:00')).toEqual(['dia_siguiente 2026-12-25 10:00']);
  });
  it('Si se contacta, no hay más avisos', () => {
    const l = lead();
    expect(simular(l, '2026-12-21 10:30', '2026-12-21 19:00')).toEqual(['mismo_dia 2026-12-21 19:00']);
    l.primer_contacto = '2026-12-21'; l.ultimo_contacto = '2026-12-21';
    expect(simular(l, '2026-12-21 19:15', '2026-12-27 23:00')).toEqual([]);
    expect(enRojo(l, '2026-12-23 10:00')).toBe(false);
  });
  it('En revisión, cerrado o anterior a la activación: no avisa', () => {
    expect(simular(lead({ en_revision: true }), '2026-12-21 10:30', '2026-12-23 12:00')).toEqual([]);
    expect(simular(lead({ estado: 'cerrado' }), '2026-12-21 10:30', '2026-12-23 12:00')).toEqual([]);
    expect(simular(lead({ fecha: '2026-12-01' }), '2026-12-21 10:30', '2026-12-23 12:00')).toEqual([]);
  });
});

describe('Recordatorio de los 7 días', () => {
  it('A los 7 días del último contacto (10:00) y cada 7 mientras siga pendiente', () => {
    const l = lead({ fecha: '2026-12-10', primer_contacto: '2026-12-10', ultimo_contacto: '2026-12-14' });
    expect(simular(l, '2026-12-20 00:00', '2027-01-05 23:45')).toEqual(['siete_dias 2026-12-21 10:00', 'siete_dias 2026-12-28 10:00', 'siete_dias 2027-01-04 10:00']);
  });
  it('«Sigue en conversación» o «Presupuesto enviado» → el contador vuelve a 7 días', () => {
    const l = lead({ fecha: '2026-12-10', primer_contacto: '2026-12-10', ultimo_contacto: '2026-12-14' });
    expect(simular(l, '2026-12-21 09:00', '2026-12-21 10:00')).toEqual(['siete_dias 2026-12-21 10:00']);
    Object.assign(l, marcarEtapa('presupuesto', '2026-12-23'));
    expect(l).toMatchObject({ etapa: 'presupuesto', ultimo_contacto: '2026-12-23' });
    expect(simular(l, '2026-12-21 10:15', '2026-12-31 23:45')).toEqual(['siete_dias 2026-12-30 10:00']);
  });
});

describe('Resumen diario de las 9:00', () => {
  it('Leads nuevos, sin contactar y los que cumplen 7 días, de cada persona', () => {
    const ls = [
      lead({ id: '1', fecha: '2026-12-21', contacto: 'Lola' }),
      lead({ id: '2', fecha: '2026-12-19', contacto: 'Lola' }),
      lead({ id: '3', fecha: '2026-12-01', primer_contacto: '2026-12-02', ultimo_contacto: '2026-12-10', contacto: 'Lola' }),
      lead({ id: '4', fecha: '2026-12-21', contacto: 'Edu' }),
    ];
    const r = resumenDe(ls, 'Lola', '2026-12-22 09:00', '2026-12-01');
    expect(r.nuevos.map((l) => l.id)).toEqual(['1']);
    expect(r.sinContactar.map((l) => l.id)).toEqual(['1', '2']);
    expect(r.sieteDias.map((l) => l.id)).toEqual(['3']);
  });
});
