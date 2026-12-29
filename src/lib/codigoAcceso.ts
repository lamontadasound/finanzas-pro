// Código de acceso (segundo candado tras la contraseña). Aquí solo se envía al
// servidor: ni se guarda en el navegador ni se compara en la app.
import { supabase } from './supabase';

export const LARGO_MIN = 4;
export const LARGO_MAX = 8;

export type EstadoCodigo =
  | { modo: 'abierto'; caduca?: string }
  | { modo: 'crear' }
  | { modo: 'pedir'; espera: number }
  | { modo: 'error' };

export interface RespuestaCodigo { ok: boolean; motivo?: 'mal' | 'espera' | 'invalido' | 'existe' | 'crear' | 'error'; quedan?: number; espera?: number; caduca?: string }

export async function leerEstadoCodigo(): Promise<EstadoCodigo> {
  const { data, error } = await supabase.rpc('codigo_estado');
  if (error || !data) return { modo: 'error' };
  if (data.estado === 'abierto') return { modo: 'abierto', caduca: data.caduca };
  if (data.estado === 'crear') return { modo: 'crear' };
  return { modo: 'pedir', espera: Number(data.espera) || 0 };
}

const pedir = async (fn: string, args: Record<string, string>): Promise<RespuestaCodigo> => {
  const { data, error } = await supabase.rpc(fn, args);
  return error || !data ? { ok: false, motivo: 'error' } : data as RespuestaCodigo;
};
export const crearCodigo = (codigo: string) => pedir('codigo_crear', { p_codigo: codigo });
export const abrirConCodigo = (codigo: string) => pedir('codigo_abrir', { p_codigo: codigo });
export const cambiarCodigo = (actual: string, nuevo: string) => pedir('codigo_cambiar', { p_actual: actual, p_nuevo: nuevo });

const espera = (s: number) => (s >= 3600 ? `${Math.ceil(s / 3600)} horas` : s > 60 ? `${Math.ceil(s / 60)} minutos` : '1 minuto');
export const mensajeEspera = (s: number) => `Demasiados intentos. Vuelve a probar en ${espera(s)}.`;

export function mensajeCodigo(r: RespuestaCodigo): string {
  if (r.motivo === 'mal') return `Código incorrecto. ${r.quedan === 1 ? 'Te queda 1 intento' : `Te quedan ${r.quedan} intentos`}.`;
  if (r.motivo === 'espera') return mensajeEspera(r.espera ?? 0);
  if (r.motivo === 'invalido') return 'Pon entre 4 y 8 números, sin repetir siempre el mismo ni usar 1234.';
  if (r.motivo === 'existe') return 'Ya tienes un código puesto. Vuelve a cargar la página.';
  return 'No se ha podido comprobar. Mira tu conexión y prueba otra vez.';
}
