import { describe, expect, it } from 'vitest';
import { casoDe, fechaLibre, respuestaPreparada, telWhatsApp } from './crmRespuestas';
const l = { nombre: 'Virginia Prueba', servicio: 'boda', servicios_ofrecidos: ['DJ'], fecha_evento: '2027-06-12', zona: 'Toledo', contacto: 'Rodrigo' };
describe('Respuesta preparada', () => {
  it('elige el caso', () => {
    expect(casoDe(l)).toBe('boda');
    expect(casoDe({ ...l, servicio: 'corporativo', servicios_ofrecidos: ['Casino'] })).toBe('casino');
    expect(casoDe({ ...l, servicio: 'otro', servicios_ofrecidos: ['Instalación'] })).toBe('instalacion');
    expect(casoDe({ ...l, servicio: 'privado' })).toBe('evento');
  });
  it('boda sin fecha: el texto de Julia, tal cual', () => {
    expect(respuestaPreparada({ ...l, nombre: 'ana prueba', fecha_evento: null, zona: '' })).toBe('¡Hola, Ana! Soy Rodrigo, de La Montada Sound, la empresa de producción audiovisual y animación. Te escribo porque hemos recibido tu solicitud.\n\n¡Enhorabuena por la boda! Gracias por pensar en nosotros. ¿Qué fecha tenéis pensada? Así miramos la disponibilidad.\n\n¿Te viene bien una llamada corta para contarnos lo que buscas y prepararte una propuesta? Dinos qué día y a qué hora te va mejor. 😊');
  });
  it('con fecha: solo dice que hay disponibilidad si el día está libre', () => {
    expect(respuestaPreparada(l, 'boda', true)).toContain('Para el 12 de junio de 2027 en Toledo tenemos disponibilidad.');
    for (const x of [false, undefined]) { const t = respuestaPreparada(l, 'boda', x); expect(t).toContain('Estamos mirando la disponibilidad para el 12 de junio de 2027'); expect(t).not.toContain('tenemos disponibilidad'); }
  });
  it('mira los eventos de ese día, sin contar cancelados, y no adivina si no puede verlos', () => {
    const e = [{ fecha: '2027-06-12' }, { fecha: '2027-06-19', estado: 'cancelado' }], f = (d: string | null, x: typeof e | null = e) => fechaLibre(d, x, '2026-12-29');
    expect([f('2027-06-12'), f('2027-06-19'), f('2027-07-01'), f(null), f('2026-01-01'), f('2027-07-01', null)]).toEqual([false, true, true, undefined, undefined, undefined]);
  });
  it('sin nombre no lo inventa, y si no es boda no felicita', () => {
    const t = respuestaPreparada({ nombre: 'Sin nombre (Email)', servicio: 'privado', fecha_evento: null, zona: '' });
    expect(t).toMatch(/^¡Hola! Soy Rodrigo, de La Montada Sound/); expect(t).toContain('¿Qué fecha'); expect(t).not.toContain('Enhorabuena');
  });
  it('firma siempre Rodrigo y nunca lleva asteriscos', () => {
    const t = respuestaPreparada({ ...l, nombre: '* Ana Prueba', zona: '* Bodega', contacto: 'Lola' } as never, 'boda', true);
    expect(t).toMatch(/^¡Hola, Ana! Soy Rodrigo,/); expect(t).toContain('12 de junio de 2027 en Bodega'); expect(t).not.toContain('*');
  });
  it('teléfonos', () => { expect([telWhatsApp('612 34 56 78'), telWhatsApp('+34 612345678'), telWhatsApp('0034612345678'), telWhatsApp('123')]).toEqual(['34612345678', '34612345678', '34612345678', '']); });
});
