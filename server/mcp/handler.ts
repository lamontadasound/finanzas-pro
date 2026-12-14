// Función única de Vercel para el conector: /api/mcp (MCP por HTTP «streamable»)
// y, por reescritura con ?ruta=, el OAuth (registro, token y metadatos).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { anonimo, clienteDeUsuario, configurado, cors, cuerpo, json, origen, sesionDeUsuario, type Peticion } from './entorno';
import { metadatosRecurso, metadatosServidor, registrar, token } from './oauth';
import { registrarLectura } from './lectura';
import { registrarEscritura } from './escritura';
import { Datos, hoyISO, type Contexto } from './datos';

const INSTRUCCIONES = `Conector de Finanzas Pro para La Montada Sound (Madrid): eventos, cobros, gastos, facturas, caja, reparto entre socios, CRM e inventario.
- Solo ve La Montada y con los permisos del usuario que conectó.
- Importes en euros con dos decimales; siempre base (sin IVA), IVA y total. Fechas en AAAA-MM-DD.
- Sublíneas: Audiovisual (id «principal»), Casino e Instalaciones.
- Las herramientas de escritura no borran nada; usa dry_run=true para enseñar el cambio antes de guardarlo y pide confirmación al usuario. Cada cambio queda en el Historial de la app.
- Lo que la app no tiene responde «No disponible»: no lo inventes.`;

export function servidor(ctx: Contexto) {
  const s = new McpServer({ name: 'finanzas-pro-la-montada', version: '1.0.0' }, { instructions: INSTRUCCIONES });
  registrarLectura(s, () => ctx);
  registrarEscritura(s, () => ctx);
  s.registerPrompt('resumen_semanal', { title: 'Resumen semanal de La Montada', description: 'Resumen de la semana: dinero, cobros, pagos, eventos y avisos.', argsSchema: { semana: z.string().optional().describe('Fecha de cualquier día de la semana (AAAA-MM-DD); por defecto, la actual') } },
    ({ semana }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `Haz el resumen semanal de La Montada${semana ? ` de la semana del ${semana}` : ''}. Usa get_overview, list_events (próximos 14 días y los de la semana), list_receivables (vencidos), list_payables y list_alerts. Estructura: 1) Dinero (banco, por cobrar, por pagar) 2) Eventos de la semana y de la siguiente 3) Cobros vencidos con cliente y días 4) Pagos pendientes 5) Eventos sin cerrar 6) Tres acciones concretas para esta semana. En español, breve, con importes en euros.` } }] }));
  s.registerResource('acuerdo_socios', 'montada://acuerdo-socios', { title: 'Acuerdo de socios', description: 'Porcentajes de reparto por sublínea y colchón de caja vigentes', mimeType: 'application/json' }, async (uri) => {
    const d = new Datos(ctx.db);
    const [pct, socios, colchon] = await Promise.all([d.porcentajes(), d.socios(), d.colchon()]);
    const nombre = (id: string) => socios.find((x) => x.id === id)?.nombre ?? id;
    return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ colchon_caja: colchon, porcentajes: pct.map((p) => ({ sublinea: p.sublinea, socio: nombre(p.socioId), porcentaje: p.porcentaje, desde: p.desde })), documento_firmado: 'No disponible: el acuerdo firmado no está subido a la app.' }, null, 1) }] };
  });
  return s;
}

const faltan = (cfg: ReturnType<typeof configurado>) => [...(cfg.supabase ? [] : ['SUPABASE_URL / SUPABASE_ANON_KEY']), ...(cfg.jwt ? [] : ['SUPABASE_LEGACY_JWT_SECRET'])];

/** Error JSON-RPC válido (en vez de un 503 suelto) cuando el servidor está mal configurado. */
async function errorRpc(req: Peticion, res: ServerResponse, que: string[]) {
  let id: unknown = null;
  try { const b = await cuerpo(req) as { id?: unknown } | { id?: unknown }[]; id = (Array.isArray(b) ? b[0]?.id : b?.id) ?? null; } catch { /* sin cuerpo */ }
  return json(res, 200, { jsonrpc: '2.0', id, error: { code: -32603, message: `Servidor MCP mal configurado: falta ${que.join(' y ')} en Vercel (Settings → Environment Variables) y volver a desplegar.` } });
}

/** Estado de la configuración, sin valores: lo usa la página «Conectar con Claude». */
function estado(res: ServerResponse) {
  const cfg = configurado();
  return json(res, 200, { ok: cfg.supabase && cfg.jwt, faltan: faltan(cfg) });
}

async function mcp(req: Peticion, res: ServerResponse) {
  cors(res);
  if (req.method === 'OPTIONS') return void res.writeHead(204).end();
  const o = origen(req);
  const noAutorizado = (msg: string) => json(res, 401, { error: 'invalid_token', error_description: msg }, { 'WWW-Authenticate': `Bearer resource_metadata="${o}/.well-known/oauth-protected-resource"` });
  const cfg = configurado();
  const auth = req.headers.authorization ?? '';
  const tk = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!cfg.supabase) return errorRpc(req, res, faltan(cfg));
  if (!tk) return noAutorizado('Falta el token. Conecta desde Claude o usa un token personal de «Conectar con Claude».');
  if (req.method !== 'POST') return json(res, 405, { error: 'Usa POST (servidor MCP sin sesión).' }, { Allow: 'POST, OPTIONS' });
  let ctx: Contexto;
  if (tk.split('.').length === 3) {
    // Sesión de la propia app (botón «Probar conexión»): Supabase valida el JWT y se usa tal cual, con su RLS.
    const { data: g, error: eg } = await anonimo().auth.getUser(tk);
    if (eg || !g.user) return noAutorizado('Sesión de la app no válida o caducada. Vuelve a entrar.');
    ctx = { db: clienteDeUsuario(tk), usuario: { id: g.user.id, nombre: (g.user.user_metadata?.nombre as string) ?? g.user.email ?? '', email: g.user.email ?? '' }, hoy: hoyISO() };
  } else {
    const { data, error } = await anonimo().rpc('mcp_resolver_token', { p_token: tk });
    if (error || !data) return noAutorizado('Token no válido, caducado o revocado.');
    const u = data as { user_id: string; email: string; nombre: string; limite_superado: boolean };
    if (u.limite_superado) return json(res, 429, { error: 'Demasiadas llamadas: máximo 120 por minuto. Espera un momento.' }, { 'Retry-After': '60' });
    if (!cfg.jwt) return errorRpc(req, res, faltan(cfg));
    ctx = { db: clienteDeUsuario(sesionDeUsuario(u.user_id, u.email)), usuario: { id: u.user_id, nombre: u.nombre, email: u.email }, hoy: hoyISO() };
  }
  const s = servidor(ctx);
  const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { void t.close(); void s.close(); });
  await s.connect(t);
  await t.handleRequest(req as never, res, await cuerpo(req));
}

export default async function handler(req: Peticion, res: ServerResponse) {
  const ruta = new URL(req.url ?? '/', 'http://x').searchParams.get('ruta') ?? '';
  try {
    if (ruta === 'token') return await token(req, res);
    if (ruta === 'register') return await registrar(req, res);
    if (ruta === 'as') return metadatosServidor(req, res);
    if (ruta === 'pr') return metadatosRecurso(req, res);
    if (ruta === 'estado') { cors(res); return estado(res); }
    return await mcp(req, res);
  } catch (e) {
    console.error('conector', e);
    if (!res.headersSent) json(res, 500, { error: 'Error interno del conector.' });
  }
}
