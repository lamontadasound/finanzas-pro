import { describe, expect, it } from 'vitest';
import type { Cliente } from '../types';
import { eventoEsDe, facturaEsDe, fichaPorNombre } from './eventoCliente';

const c = (id: string, nombre: string, nifCif = ''): Cliente => ({ id, nombre, nifCif, esEmpresa: true, createdAt: '' });
const loot = c('r', 'Loot Prueba SL', 'B-00000001'), feria = c('f', 'Feria'), todos = [loot, feria];

describe('cliente de un evento', () => {
  it('manda el enlace aunque el nombre del evento sea otro', () => {
    expect(eventoEsDe({ cliente: 'Feria', clienteId: 'r' }, loot, todos)).toBe(true);
    expect(eventoEsDe({ cliente: 'Feria', clienteId: 'r' }, feria, todos)).toBe(false);
  });
  it('sin enlace compara el nombre, y no elige si hay dos iguales', () => {
    expect(eventoEsDe({ cliente: ' feria ' }, feria, todos)).toBe(true);
    expect(fichaPorNombre('Feria', [...todos, c('f2', 'feria')])).toBeUndefined();
    expect(fichaPorNombre('', todos)).toBeUndefined();
  });
  it('encuentra las facturas por NIF aunque cambie el nombre o el formato', () => {
    expect(facturaEsDe({ cliente: 'Otro nombre', clienteSnapshot: { nif_cif: 'b00000001' } as Partial<Cliente> }, loot)).toBe(true);
    expect(facturaEsDe({ cliente: 'Loot Prueba SL', clienteSnapshot: { nifCif: 'B99999999' } }, loot)).toBe(false);
    expect(facturaEsDe({ cliente: 'Loot Prueba SL', clienteSnapshot: { nifCif: 'Calle Mayor 20, 28001 Madrid' } }, loot)).toBe(true);
    expect(facturaEsDe({ cliente: 'Feria' }, feria)).toBe(true);
  });
});
