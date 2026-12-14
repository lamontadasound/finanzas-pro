// Configuración del servidor MCP (Vercel Functions). Las claves vienen de las
// variables de entorno de Vercel; nunca del código.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHmac } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
/** Clave «Legacy JWT Secret» de Supabase (Settings → JWT Keys). La pone Julia en Vercel. */
const JWT_SECRET = process.env.SUPABASE_LEGACY_JWT_SECRET || '';

export const configurado = () => ({ supabase: !!(SUPABASE_URL && SUPABASE_ANON), jwt: !!JWT_SECRET });

export const anonimo = (): SupabaseClient => createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false, autoRefreshToken: false } });

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Sesión de Supabase del usuario, de 10 minutos, para que cada consulta pase por sus permisos (RLS). */
export function sesionDeUsuario(userId: string, email?: string): string {
  const ahora = Math.floor(Date.now() / 1000);
  const cab = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const cuerpo = b64url(JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated', email, iat: ahora, exp: ahora + 600, iss: `${SUPABASE_URL}/auth/v1` }));
  const firma = b64url(createHmac('sha256', JWT_SECRET).update(`${cab}.${cuerpo}`).digest());
  return `${cab}.${cuerpo}.${firma}`;
}
export const clienteDeUsuario = (jwt: string): SupabaseClient => createClient(SUPABASE_URL, SUPABASE_ANON, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${jwt}` } },
});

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
