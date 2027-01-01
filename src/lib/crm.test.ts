import { describe, expect, it } from 'vitest';
import { errorDeLead, textosServicio, escritoHoy, fechaBorrado, metricasCRM, planDiario, respuesta, tocaEscribir } from './crm';
import type { Lead } from './soundLeads';

const lead = (x: Partial<Lead>): Lead => ({ id: Math.random().toString(), numero: 1, nombre: 'Ana', email: '', telefono: '', contacto: 'Edu', nif: '', direccion: '', canal: 'Web', servicio: 'boda', servicios_ofrecidos: ['DJ'], estado: 'pendiente', motivo: '', notas: '', fecha: '2026-12-01', cierre: null, ...x });
const n = (p: ReturnType<typeof planDiario>) => [p.avisar.length, p.ghosting.length, p.preavisar.length, p.borrar.length];

describe('seguimiento de leads', () => {
  it('avisa a los 7 días, repite cada 7 y «Escrito hoy» reinicia la cuenta', () => {
    const l = lead({ ultimo_contacto: '2026-12-03' });
    expect([tocaEscribir(l, '2026-12-09'), tocaEscribir(l, '2026-12-10')]).toEqual([false, true]);
    expect(n(planDiario([l], '2026-12-10', '2026-12-01'))).toEqual([1, 0, 0, 0]);
    expect(n(planDiario([{ ...l, ultimo_aviso_en: '2026-12-10' }], '2026-12-16', '2026-12-01'))).toEqual([0, 0, 0, 0]);
    expect(n(planDiario([{ ...l, ultimo_aviso_en: '2026-12-10' }], '2026-12-17', '2026-12-01'))).toEqual([1, 0, 0, 0]);
    const e = { ...l, ...escritoHoy(l, '2026-12-17', '10:00') };
    expect(e).toMatchObject({ seguimientos: 1, ultimo_contacto: '2026-12-17', ultimo_aviso_en: null });
    expect(e.primer_contacto).toBeUndefined(); // lead antiguo: no se inventa la primera respuesta
    expect(tocaEscribir(e, '2026-12-23')).toBe(false);
  });
  it('apagado no hace nada; al encenderlo, los 30 días cuentan desde ese día', () => {
    const viejo = lead({ fecha: '2026-07-01' });
    expect(n(planDiario([viejo], '2026-12-16', null))).toEqual([0, 0, 0, 0]);
    expect(n(planDiario([viejo], '2026-12-16', '2026-12-16'))).toEqual([1, 0, 0, 0]);
    expect(n(planDiario([viejo], '2027-01-15', '2026-12-16'))).toEqual([0, 1, 0, 0]);
  });
  it('borra a los 30 días de perdido, siempre con 3 días de aviso, y se puede aplazar', () => {
    const ini = '2026-01-01', p = lead({ estado: 'no_convertido', motivo_perdida: 'precio', cierre: '2026-11-01' });
    expect(fechaBorrado(p, ini)).toBe('2026-12-01');
    expect(n(planDiario([p], '2026-11-27', ini))).toEqual([0, 0, 0, 0]);
    expect(n(planDiario([p], '2026-11-28', ini))).toEqual([0, 0, 1, 0]);
    const av = { ...p, aviso_borrado_en: '2026-11-28', aviso_borrado_para: '2026-12-01' };
    expect(n(planDiario([av], '2026-11-30', ini))).toEqual([0, 0, 0, 0]);
    expect(n(planDiario([av], '2026-12-01', ini))).toEqual([0, 0, 0, 1]);
    // La tarea no corrió a tiempo: avisa primero y borra 3 días después.
    const tarde = planDiario([p], '2026-12-05', ini);
    expect([n(tarde), tarde.preavisar[0].fecha]).toEqual([[0, 0, 1, 0], '2026-12-08']);
    const tardeAv = { ...p, aviso_borrado_en: '2026-12-05', aviso_borrado_para: tarde.preavisar[0].para };
    expect([n(planDiario([tardeAv], '2026-12-07', ini)), n(planDiario([tardeAv], '2026-12-08', ini))]).toEqual([[0, 0, 0, 0], [0, 0, 0, 1]]);
    const mas = { ...av, conservar_hasta: '2026-12-31' };
    expect(n(planDiario([mas], '2026-12-01', ini))).toEqual([0, 0, 0, 0]);
    expect(n(planDiario([mas], '2026-12-28', ini))).toEqual([0, 0, 1, 0]);
  });
  it('los convertidos y los ya anónimos no se tocan nunca', () => {
    expect(n(planDiario([lead({ estado: 'convertido', cierre: '2020-01-01' }), lead({ estado: 'no_convertido', cierre: '2020-01-01', anonimizado_en: '2020-02-01' })], '2026-12-15', '2020-01-01'))).toEqual([0, 0, 0, 0]);
  });
});
it('solo obliga al nombre, la fecha de entrada y el motivo si se ha perdido', () => {
  expect(errorDeLead(lead({ contacto: '', canal: '', servicios_ofrecidos: [] }))).toBeNull();
  expect(errorDeLead(lead({ nombre: ' ' }))).toMatch(/nombre/);
  expect(errorDeLead(lead({ estado: 'no_convertido' }))).toMatch(/perdido/);
  expect(errorDeLead(lead({ estado: 'no_convertido', motivo_perdida: 'precio' }))).toBeNull();
  expect(errorDeLead(lead({ estado: 'no_convertido', motivo_perdida: 'otro' }))).toMatch(/motivo/);
});
it('los servicios antiguos cuentan en la lista corta', () => {
  const t = (servicio: string, xs: string[]) => textosServicio({ servicio, servicios_ofrecidos: xs });
  expect([t('boda', ['Pack normal', 'Casino']), t('corporativo', []), t('otro', ['Instalación']), t('sin_clasificar', [])]).toEqual([['Casino', 'Audiovisual · Boda'], ['Audiovisual · Evento corporativo'], ['Instalación'], []]);
});
it('calcula las métricas contando también los anónimos', () => {
  const m = metricasCRM([
    lead({ estado: 'convertido', precio_acordado: 1000, servicios_ofrecidos: ['DJ', 'Casino'], primer_contacto: '2026-12-01', hora_entrada: '10:00', hora_primer_contacto: '12:30' }),
    lead({ estado: 'no_convertido', motivo_perdida: 'precio', presupuesto_importe: 1700, anonimizado_en: '2026-12-30', primer_contacto: '2026-12-03' }),
    lead({ contacto: '', canal: 'Recomendación', recomendado_por: 'DJ Carlins', fecha: '2026-11-10' }),
  ]);
  expect(m.total).toMatchObject({ total: 3, convertidos: 1, conversion: 33.3, importe: 1000 });
  expect(m.servicios.map((s) => [s.clave, s.total, s.importeMedio])).toEqual([['Audiovisual · Boda', 3, 1000], ['Casino', 1, 1000]]);
  expect(m.personas.map((p) => p.clave)).toEqual(['Edu', 'Sin asignar']);
  expect(m.motivos).toEqual([{ motivo: 'Precio', n: 1 }]);
  expect(m.presupuestoMedio).toMatchObject({ ganado: 1000, perdido: 1700 });
  expect(m.canalPorMes.map((x) => [x.mes, x.total])).toEqual([['2026-11', 1], ['2026-12', 2]]);
  expect(m.recomendadores[0].clave).toBe('DJ Carlins');
  expect(respuesta(lead({ primer_contacto: '2026-12-01', hora_entrada: '10:00', hora_primer_contacto: '12:30' }))).toEqual({ horas: 2.5, exacta: true });
  expect(m.porRespuesta.map((g) => g.clave)).toEqual(['El mismo día', 'De 2 a 3 días', 'Sin apuntar']);
});
