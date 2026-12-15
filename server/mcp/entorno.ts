// Configuración del servidor MCP (Vercel Functions). Las claves vienen de las
// variables de entorno de Vercel; nunca del código.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
/** Clave secreta de Supabase (Settings → API Keys → Secret keys, «sb_secret_…»). Solo existe en el servidor. */
const CLAVE_SECRETA = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();

/** Evita el despiste de pegar la clave pública: con ella todo saldría vacío. */
export function esClaveSecreta(k: string): boolean {
  if (k.startsWith('sb_secret_')) return true;
  try { return JSON.parse(Buffer.from(k.split('.')[1] ?? '', 'base64url').toString()).role === 'service_role'; } catch { return false; }
}
/** Qué falta en Vercel para que el conector funcione (nombres, nunca valores). */
export const faltan = (): string[] => [
  ...(SUPABASE_URL && SUPABASE_ANON ? [] : ['SUPABASE_URL / SUPABASE_ANON_KEY']),
  ...(esClaveSecreta(CLAVE_SECRETA) ? [] : [CLAVE_SECRETA ? 'SUPABASE_SERVICE_ROLE_KEY (la que hay no es una clave secreta)' : 'SUPABASE_SERVICE_ROLE_KEY']),
];

export const anonimo = (): SupabaseClient => createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false, autoRefreshToken: false } });

/** Cliente con la clave secreta: se salta el RLS. Solo lo usa handler.ts para crear el `Acceso` del usuario. */
export const servicio = (): SupabaseClient => createClient(SUPABASE_URL, CLAVE_SECRETA, { auth: { persistSession: false, autoRefreshToken: false } });

export interface Peticion extends IncomingMessage { body?: unknown; query?: Record<string, string | string[]> }

export const origen = (req: IncomingMessage) => {
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'finanzas-pro10.vercel.app';
  const proto = (req.headers['x-forwarded-proto'] as string) || (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
};
export function cors(res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version');
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
}
export function json(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}
/** Cuerpo de la petición: Vercel ya lo entrega parseado; si no, se lee. */
export async function cuerpo(req: Peticion): Promise<unknown> {
  if (req.body !== undefined && req.body !== null && req.body !== '') {
    if (typeof req.body === 'string') return parsear(req.body, req.headers['content-type']);
    if (Buffer.isBuffer(req.body)) return parsear(req.body.toString('utf8'), req.headers['content-type']);
    return req.body;
  }
  const trozos: Buffer[] = [];
  for await (const t of req) trozos.push(t as Buffer);
  return parsear(Buffer.concat(trozos).toString('utf8'), req.headers['content-type']);
}
function parsear(texto: string, tipo?: string): unknown {
  if (!texto) return {};
  if ((tipo ?? '').includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(texto));
  try { return JSON.parse(texto); } catch { return Object.fromEntries(new URLSearchParams(texto)); }
}
