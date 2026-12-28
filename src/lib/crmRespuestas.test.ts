import { describe, expect, it } from 'vitest';
import { casoDe, respuestaPreparada, telWhatsApp } from './crmRespuestas';
const l = { nombre: 'Virginia Prueba', servicio: 'boda', servicios_ofrecidos: ['DJ'], fecha_evento: '2027-06-12', zona: 'Toledo', contacto: 'Rodrigo' };
describe('Respuesta preparada', () => {
  it('elige el caso', () => {
    expect(casoDe(l)).toBe('boda');
    expect(casoDe({ ...l, servicio: 'corporativo', servicios_ofrecidos: ['Casino'] })).toBe('casino');
    expect(casoDe({ ...l, servicio: 'otro', servicios_ofrecidos: ['Instalación'] })).toBe('instalacion');
    expect(casoDe({ ...l, servicio: 'privado' })).toBe('evento');
  });
  it('boda con fecha: felicita, dice la fecha, no promete que esté libre y propone llamada', () => {
    const t = respuestaPreparada(l);
    expect(t).toMatch(/^Hola, Virginia\. Soy Rodrigo, de La Montada\./);
    expect(t).toContain('Enhorabuena'); expect(t).toContain('12 de junio de 2027 en Toledo'); expect(t).toContain('mirando la disponibilidad'); expect(t).toContain('llamada');
  });
  it('sin fecha la pide, y sin nombre no lo inventa', () => {
    const t = respuestaPreparada({ nombre: 'Sin nombre (Email)', servicio: 'privado', fecha_evento: null, zona: '' });
    expect(t).toMatch(/^Hola\. Soy del equipo de La Montada/); expect(t).toContain('¿Qué fecha');
  });
  it('teléfonos', () => { expect([telWhatsApp('612 34 56 78'), telWhatsApp('+34 612345678'), telWhatsApp('0034612345678'), telWhatsApp('123')]).toEqual(['34612345678', '34612345678', '34612345678', '']); });
});
