import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ rpc: vi.fn(), cargar: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc: m.rpc } }));
vi.mock('./crmSound', async (o) => ({ ...(await o<typeof import('./crmSound')>()), cargarCRM: m.cargar }));
import type { FichaCRM } from './crmSound';
import { buscarFicha, guardarClienteEnBase } from './fichas';

const f = (id: string, nombre: string, x = {}) => ({ cliente_id: id, etapa: 'contacto', notas: 'nota', proxima_accion: '', fecha_seguimiento: null, contacto_nombre: 'Persona', tipo_servicio: 'boda', cliente: { id, nombre, nifCif: '', direccion: '', email: '', telefono: '', esEmpresa: true, createdAt: '', ...x } }) as unknown as FichaCRM;
beforeEach(() => { vi.clearAllMocks(); m.rpc.mockResolvedValue({ data: 'n', error: null }); });

it('encuentra la ficha por NIF aunque cambie el nombre, y no usa la elegida si el NIF es de otro', () => {
  const fs = [f('a', 'Uno', { nifCif: 'B-00000001' }), f('b', 'Dos', { nifCif: 'B00000002' })];
  expect(buscarFicha({ nombre: 'Otro', nifCif: 'b00000001' }, fs)?.cliente_id).toBe('a');
  expect(buscarFicha({ nombre: 'Dos', nifCif: 'B00000002' }, fs, 'a')?.cliente_id).toBe('b');
  expect(buscarFicha({ nombre: 'Uno', nifCif: 'B00000009' }, fs)).toBeUndefined();
});
it('completa solo lo vacío, sin pisar los datos ni las notas de la ficha', async () => {
  m.cargar.mockResolvedValue([f('a', 'Uno', { nifCif: 'B00000001', telefono: '600' })]);
  expect(await guardarClienteEnBase({ nombre: 'Uno SL', nifCif: 'B00000001', telefono: '700', direccion: 'Calle 1' })).toEqual({ id: 'a', nombre: 'Uno', nueva: false });
  expect(m.rpc).toHaveBeenCalledTimes(1);
  expect(m.rpc).toHaveBeenCalledWith('guardar_carpeta_sound', expect.objectContaining({ p_id: 'a', p_notas: 'nota', p_datos: expect.objectContaining({ nombre: 'Uno', telefono: '600', direccion: 'Calle 1', contacto_nombre: 'Persona', tipo_servicio: 'boda' }) }));
});
it('crea la ficha si el cliente no está', async () => {
  m.cargar.mockResolvedValueOnce([]).mockResolvedValueOnce([f('n', 'Nuevo')]);
  expect(await guardarClienteEnBase({ nombre: ' Nuevo ', nifCif: 'B00000003' })).toEqual({ id: 'n', nombre: 'Nuevo', nueva: true });
  expect(m.rpc.mock.calls.map((c) => c[0])).toEqual(['crear_carpeta_sound', 'guardar_carpeta_sound']);
});
it('si no se pueden leer las fichas no crea nada, para no duplicar', async () => {
  m.cargar.mockRejectedValue(new Error('sin conexión'));
  await expect(guardarClienteEnBase({ nombre: 'Uno' })).rejects.toThrow();
  expect(m.rpc).not.toHaveBeenCalled();
});
