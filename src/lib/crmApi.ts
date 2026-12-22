// Llamadas de la app al servidor del CRM (/api/crm) con la sesión de quien la usa.
import { supabase } from './supabase';

export async function llamarCRM<T = Record<string, unknown>>(ruta: string, body?: object): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Inicia sesión de nuevo.');
  const r = await fetch(`/api/crm?ruta=${ruta}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se ha podido conectar con el servidor del CRM.');
  return j;
}
export interface ConfigCRM { automatico: boolean; automatico_desde: string | null; modo_revision: boolean; revision_desde: string | null; responsables: string[]; ignorar: string[]; carpeta_leida_en: string | null; carpeta_resultado: { nuevos: number; leads: number; anadidos: number; errores: number; fallo?: string } | null }
export interface AjustesEntrada { ia: boolean; buzon: boolean; revision: { dia: string; recibidos: number; leads_creados: number; anadidos: number; ignorados: number; errores: number; revisados: number; aprobados_sin_cambios_pct: number | null } }
export interface FilaCorreoCRM { id: string; message_id: string; recibido_en: string; de: string; de_nombre: string; asunto: string; texto: string; adjuntos: { nombre: string; tipo: string; tam: number }[]; canal: string | null; resultado: 'pendiente' | 'lead_creado' | 'actividad' | 'ignorado' | 'error' | 'prueba'; motivo: string; lead_id: string | null; datos: Record<string, unknown> | null; intentos: number }
export const RESULTADOS: Record<FilaCorreoCRM['resultado'], [string, 'positive' | 'info' | 'neutral' | 'negative' | 'warning']> = {
  lead_creado: ['Lead creado', 'positive'], actividad: ['Añadido a un lead', 'info'], ignorado: ['Ignorado', 'neutral'], error: ['Error – reprocesar', 'negative'], pendiente: ['Sin procesar', 'warning'], prueba: ['Prueba', 'neutral'],
};
