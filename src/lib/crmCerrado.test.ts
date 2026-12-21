import { describe, expect, it } from 'vitest';
import { cerradoDelContacto, cerrar, errorDeLead, fechaBorrado, grupo, paraCerrar, planDiario, reabrir, tocaEscribir } from './crm';
import type { Lead } from './soundLeads';

const lead = (x: Partial<Lead>): Lead => ({ id: Math.random().toString(), numero: 1, nombre: 'Ana', email: '', telefono: '', contacto: 'Edu', nif: '', direccion: '', canal: 'Web', servicio: 'boda', servicios_ofrecidos: ['DJ'], estado: 'pendiente', motivo: '', notas: '', fecha: '2026-12-01', cierre: null, ...x });

describe('estado Cerrado', () => {
  it('no pide motivo y la nota es opcional', () => {
    expect(errorDeLead(lead({ estado: 'cerrado' }))).toBeNull();
    expect(cerrar('2026-12-21')).toEqual({ estado: 'cerrado', cierre: '2026-12-21', motivo_perdida: null, ultimo_aviso_en: null });
    expect(cerrar('2026-12-21', ' sin noticias ')).toMatchObject({ motivo: 'sin noticias' });
  });
  it('no avisa ni pasa a ghosting; se borran sus datos a los 30 días como los perdidos', () => {
    const l = lead({ estado: 'cerrado', cierre: '2026-12-21', fecha: '2026-09-01' });
    expect(tocaEscribir(l, '2026-12-30')).toBe(false);
    expect(fechaBorrado(l, '2026-12-01')).toBe('2027-01-20');
    const p = planDiario([l], '2027-01-18', '2026-12-01');
    expect([p.avisar.length, p.ghosting.length, p.preavisar.length]).toEqual([0, 0, 1]);
  });
  it('reabrir lo devuelve a Pendiente', () => {
    expect(reabrir('2026-12-21')).toMatchObject({ estado: 'pendiente', cierre: null, motivo: '' });
  });
  it('cierre masivo: pendientes con X días o más sin actividad', () => {
    const viejo = lead({ id: 'v', fecha: '2026-09-01' }), reciente = lead({ id: 'r', fecha: '2026-12-01' }), escrito = lead({ id: 'e', fecha: '2026-09-01', ultimo_contacto: '2026-12-10' });
    expect(paraCerrar([viejo, reciente, escrito, lead({ id: 'c', estado: 'convertido', fecha: '2026-01-01' })], '2026-12-21').map((l) => l.id)).toEqual(['v']);
    expect(paraCerrar([viejo, reciente, escrito], '2026-12-21', 11).map((l) => l.id)).toEqual(['v', 'r', 'e']);
  });
  it('si vuelve a escribir el contacto se encuentra su lead cerrado', () => {
    const c = lead({ id: 'c', estado: 'cerrado', email: 'Ana@X.es', telefono: '+34 600 11 22 33' });
    expect(cerradoDelContacto([c], { email: 'ana@x.es' })?.id).toBe('c');
    expect(cerradoDelContacto([c], { telefono: '600112233' })?.id).toBe('c');
    expect(cerradoDelContacto([{ ...c, estado: 'pendiente' }], { email: 'ana@x.es' })).toBeUndefined();
    expect(cerradoDelContacto([c], { email: '' })).toBeUndefined();
  });
  it('métricas: los cerrados van aparte y hay dos conversiones', () => {
    const g = grupo('Total', [lead({ estado: 'convertido' }), lead({ estado: 'no_convertido', motivo_perdida: 'precio' }), lead({ estado: 'cerrado' }), lead({ estado: 'cerrado' })]);
    expect(g).toMatchObject({ total: 4, convertidos: 1, perdidos: 1, cerrados: 2, pendientes: 0, conversion: 25, conversionConocida: 50 });
    expect(grupo('x', [lead({ estado: 'cerrado' })]).conversionConocida).toBeNull();
  });
});
