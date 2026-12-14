// OAuth 2.1 para el conector de Claude: descubrimiento (RFC 8414 y 9728),
// registro dinámico de clientes (RFC 7591) y canje de códigos con PKCE.
// La autorización la da el usuario en la app (/conectar-claude/autorizar).
import type { ServerResponse } from 'node:http';
import { anonimo, cors, cuerpo, json, origen, type Peticion } from './entorno';

export function metadatosServidor(req: Peticion, res: ServerResponse) {
  cors(res);
  const o = origen(req);
  json(res, 200, {
    issuer: o,
    authorization_endpoint: `${o}/conectar-claude/autorizar`,
    token_endpoint: `${o}/api/oauth-token`,
    registration_endpoint: `${o}/api/oauth-register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['montada'],
  });
}

export function metadatosRecurso(req: Peticion, res: ServerResponse) {
  cors(res);
  const o = origen(req);
  json(res, 200, { resource: `${o}/api/mcp`, authorization_servers: [o], bearer_methods_supported: ['header'], scopes_supported: ['montada'], resource_name: 'La Montada · Finanzas Pro' });
}

export async function registrar(req: Peticion, res: ServerResponse) {
  cors(res);
  if (req.method === 'OPTIONS') return void res.writeHead(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'invalid_request' });
  const b = (await cuerpo(req)) as { client_name?: string; redirect_uris?: unknown };
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
  if (!uris.length) return json(res, 400, { error: 'invalid_redirect_uri', error_description: 'Faltan redirect_uris' });
  const { data, error } = await anonimo().rpc('mcp_registrar_cliente', { p_nombre: b.client_name ?? 'Claude', p_redirect_uris: uris });
  if (error) return json(res, 400, { error: 'invalid_client_metadata', error_description: error.message });
  json(res, 201, {
    client_id: data, client_name: b.client_name ?? 'Claude', redirect_uris: uris, client_id_issued_at: Math.floor(Date.now() / 1000),
    token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
  });
}

export async function token(req: Peticion, res: ServerResponse) {
  cors(res);
  if (req.method === 'OPTIONS') return void res.writeHead(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'invalid_request' });
  const b = { ...((await cuerpo(req)) as Record<string, string>) };
  // Algunos clientes mandan el client_id por HTTP Basic en vez de en el cuerpo.
  const basic = req.headers.authorization ?? '';
  if (!b.client_id && basic.toLowerCase().startsWith('basic ')) b.client_id = decodeURIComponent(Buffer.from(basic.slice(6), 'base64').toString('utf8').split(':')[0] ?? '');
  const db = anonimo();
  let r;
  if (b.grant_type === 'authorization_code') {
    if (!b.code || !b.code_verifier || !b.client_id || !b.redirect_uri) return json(res, 400, { error: 'invalid_request' });
    r = await db.rpc('mcp_canjear_codigo', { p_code: b.code, p_verifier: b.code_verifier, p_client_id: b.client_id, p_redirect_uri: b.redirect_uri });
  } else if (b.grant_type === 'refresh_token') {
    if (!b.refresh_token || !b.client_id) return json(res, 400, { error: 'invalid_request' });
    r = await db.rpc('mcp_refrescar', { p_refresh: b.refresh_token, p_client_id: b.client_id });
  } else return json(res, 400, { error: 'unsupported_grant_type' });
  if (r.error || !r.data) return json(res, 400, { error: 'invalid_grant' });
  const t = r.data as { access_token: string; refresh_token?: string; expires_in: number };
  json(res, 200, { access_token: t.access_token, token_type: 'Bearer', expires_in: t.expires_in, refresh_token: t.refresh_token ?? undefined, scope: 'montada' });
}
