import { describe, expect, it } from 'vitest';
import { clausulasTrabajador, contratoTrabajadorPdf, nuevoContratoTrabajador, nuevoTrabajador, validarContratoTrabajador } from './contratoTrabajador';
const t = { ...nuevoTrabajador(), relacion: 'laboral' as const, nombre: 'Persona Prueba', puesto: 'Técnico de sonido' };
const texto = (c: Parameters<typeof clausulasTrabajador>[0]) => clausulasTrabajador(c).flatMap((x) => [x.titulo, ...x.parrafos]).join('\n');
describe('Contrato de trabajador', () => {
  it('Temporal: exige la causa y la escribe', () => {
    const c = { ...nuevoContratoTrabajador(t), tipo: 'temporal' as const, causa: '' };
    expect(validarContratoTrabajador(c)).toContain('temporal');
    const ok = { ...c, causa: 'Campaña de Navidad' };
    expect(validarContratoTrabajador(ok)).toBeNull(); expect(texto(ok)).toContain('Campaña de Navidad');
  });
  it('Autónomo: sin nómina, vacaciones ni jornada', () => {
    const x = texto(nuevoContratoTrabajador({ ...t, relacion: 'autonomo' }));
    expect(x).toContain('contra factura'); expect(x).not.toMatch(/VACACIONES|JORNADA|IRPF/);
  });
  it('Vacaciones por debajo de 30 días: no deja', () => { expect(validarContratoTrabajador({ ...nuevoContratoTrabajador(t), vacaciones: 22 })).toContain('30'); });
  it('Genera el PDF con datos vacíos', () => { expect(contratoTrabajadorPdf(nuevoContratoTrabajador(t), { razonSocial: '', nif: '', direccion: '' }).getNumberOfPages()).toBeGreaterThan(0); });
});
