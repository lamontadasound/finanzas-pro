import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Widget, Btn, Field, Pill } from '../../components/kit';
import { Button2 } from '../../components/ui2/Button';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import { useConfirmStore } from '../../store/useConfirmStore';

const URL_MCP = `${window.location.origin}/api/mcp`;
const fecha = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const errorTexto = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : 'No se pudo completar.');

type Paso = { nombre: string; ok: boolean; detalle: string };

const NOMBRE_PRUEBA = 'Prueba de conexión (automática)';
const revocarPruebas = async () => {
  const { data } = await supabase.rpc('mcp_mis_tokens');
  for (const t of ((data ?? []) as Token[]).filter((x) => x.nombre === NOMBRE_PRUEBA && !x.revocado_en)) await supabase.rpc('mcp_revocar_token', { p_id: t.id });
};

/** Recorre el mismo camino que Claude, con un token del conector creado solo para la prueba y revocado al acabar. */
async function probarConector(): Promise<Paso[]> {
  const { data, error } = await supabase.rpc('mcp_crear_token_personal', { p_nombre: NOMBRE_PRUEBA });
  const tokenConector = (data as { access_token?: string } | null)?.access_token;
  if (error || !tokenConector) return [{ nombre: 'Token del conector', ok: false, detalle: errorTexto(error) }];
  try { return await recorrer(tokenConector); } finally { await revocarPruebas(); }
}
async function recorrer(tokenConector: string): Promise<Paso[]> {
  let id = 0;
  const rpc = async (method: string, params?: unknown) => {
    const r = await fetch(URL_MCP, { method: 'POST', headers: { Authorization: `Bearer ${tokenConector}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Mcp-Protocol-Version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
    const texto = await r.text();
    let j: { result?: unknown; error?: { message?: string } };
    try { j = JSON.parse(texto); } catch { throw new Error(`HTTP ${r.status}: ${texto.slice(0, 200) || 'respuesta vacía'}`); }
    if (!r.ok || j.error) throw new Error(j.error?.message ?? `HTTP ${r.status}: ${texto.slice(0, 200)}`);
    return j.result as Record<string, unknown>;
  };
  const pasos: Paso[] = [];
  const paso = async (nombre: string, f: () => Promise<string>) => {
    try { pasos.push({ nombre, ok: true, detalle: await f() }); return true; } catch (e) { pasos.push({ nombre, ok: false, detalle: errorTexto(e) }); return false; }
  };
  if (!await paso('Inicio de sesión (OAuth)', async () => {
    const sinToken = await fetch(URL_MCP, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (sinToken.status !== 401 || !sinToken.headers.get('WWW-Authenticate')) throw new Error(`Sin token tendría que pedir acceso (401) y responde ${sinToken.status}.`);
    const m = await fetch('/.well-known/oauth-authorization-server').then((r) => r.json()) as { authorization_endpoint?: string; token_endpoint?: string; registration_endpoint?: string };
    if (!m.authorization_endpoint || !m.token_endpoint || !m.registration_endpoint) throw new Error('Faltan direcciones de OAuth.');
    return 'Claude encuentra la pantalla de permiso';
  })) return pasos;
  if (!await paso('initialize', async () => { const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba-finanzas-pro', version: '1' } }); return `Protocolo ${String(r.protocolVersion)} · ${String((r.serverInfo as { name?: string })?.name ?? '')}`; })) return pasos;
  if (!await paso('tools/list', async () => `${((await rpc('tools/list')).tools as unknown[]).length} herramientas`)) return pasos;
  await paso('get_overview', async () => {
    const r = await rpc('tools/call', { name: 'get_overview', arguments: {} }) as { isError?: boolean; content?: { text?: string }[] };
    const t = r.content?.[0]?.text ?? '';
    if (r.isError) throw new Error(t || 'La herramienta devolvió un error.');
    return t.length > 160 ? `${t.slice(0, 160)}…` : t;
  });
  return pasos;
}

interface Token { id: string; tipo: 'oauth' | 'personal'; nombre: string; created_at: string; expira: string; ultimo_uso: string | null; revocado_en: string | null }
interface Cambio { id: string; user_id: string; via: string; herramienta: string; entidad: string; entidad_id: string | null; antes: unknown; despues: unknown; created_at: string }

/** «Conectar con Claude»: dirección del conector, pasos, tokens personales e Historial de cambios hechos con Claude. */
export function ConectarClaude() {
  const confirm = useConfirmStore((s) => s.show);
  const [vista, setVista] = useState<'conectar' | 'historial'>('conectar');
  const [tokens, setTokens] = useState<Token[]>([]);
  const [nuevo, setNuevo] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiado, setCopiado] = useState('');
  const [faltan, setFaltan] = useState<string[]>([]);
  const [prueba, setPrueba] = useState<Paso[] | null>(null);
  const [probando, setProbando] = useState(false);
  useEffect(() => { void fetch(`${URL_MCP}?ruta=estado`).then((r) => r.json()).then((j: { faltan?: string[] }) => setFaltan(j.faltan ?? [])).catch(() => setFaltan([])); }, []);
  const probar = async () => { setProbando(true); setPrueba(null); try { setPrueba(await probarConector()); } catch (e) { setError(errorTexto(e)); } finally { setProbando(false); void cargar(); } };

  const cargar = async () => { const { data, error: e } = await supabase.rpc('mcp_mis_tokens'); if (e) setError(e.message); else setTokens((data ?? []) as Token[]); };
  useEffect(() => { void cargar(); }, []);

  const copiar = async (texto: string, que: string) => { try { await navigator.clipboard.writeText(texto); setCopiado(que); setTimeout(() => setCopiado(''), 2000); } catch { setError('No se pudo copiar: selecciónalo y cópialo a mano.'); } };
  const crear = async () => {
    setBusy(true); setError('');
    const { data, error: e } = await supabase.rpc('mcp_crear_token_personal', { p_nombre: nombre.trim() || 'Token personal' });
    setBusy(false);
    if (e) return setError(errorTexto(e));
    setNuevo((data as { access_token: string }).access_token); setNombre(''); void cargar();
  };
  const revocar = (t: Token) => confirm(`«${t.nombre}» dejará de funcionar al momento. Si es la conexión de Claude, tendrás que volver a conectar.`, () => {
    void supabase.rpc('mcp_revocar_token', { p_id: t.id }).then(({ error: e }) => { if (e) setError(errorTexto(e)); else void cargar(); });
  }, { title: 'Revocar acceso', confirmLabel: 'Revocar' });

  const activos = tokens.filter((t) => !t.revocado_en && new Date(t.expira) > new Date());
  return (
    <div className="page-stack">
      <PageHeader title="Conectar con Claude" />
      <div className="flex gap-2 mb-4">
        <Btn type="button" variant={vista === 'conectar' ? undefined : 'ghost'} onClick={() => setVista('conectar')}>Conexión</Btn>
        <Btn type="button" variant={vista === 'historial' ? undefined : 'ghost'} onClick={() => setVista('historial')}>Historial de cambios</Btn>
      </div>
      {error && <p className="text-danger-600 text-[14px] mb-3" role="alert">{error}</p>}
      {vista === 'historial' ? <Historial /> : (
        <div className="grid gap-4">
          {faltan.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-[14px] text-amber-900" role="alert">
              <b>Servidor MCP mal configurado: falta {faltan.join(' y ')}.</b> Claude no podrá terminar de conectar hasta que se añada en Vercel (Settings → Environment Variables, en Production) y se vuelva a desplegar.
              {faltan.some((f) => f.startsWith('SUPABASE_SERVICE_ROLE_KEY')) && <> El valor está en Supabase → Project Settings → API Keys → Secret keys («sb_secret_…»).</>}
            </div>
          )}
          <Widget title="Probar conexión">
            <p className="text-[14px] text-ink-2">Llama al conector como lo hace Claude (initialize, lista de herramientas y get_overview) usando un token del conector, no tu sesión de la app. Si sale todo OK, Claude también conecta. El token se borra al terminar.</p>
            <div className="mt-3"><Btn type="button" onClick={() => void probar()} disabled={probando}>{probando ? 'Probando…' : 'Probar conexión'}</Btn></div>
            {prueba && (
              <ul className="mt-3 space-y-1.5 text-[14px]">
                {prueba.map((p) => <li key={p.nombre} className="flex gap-2 items-start"><Pill tone={p.ok ? 'positive' : 'negative'}>{p.ok ? 'OK' : 'Error'}</Pill><span><b>{p.nombre}</b> · <span className="break-all">{p.detalle}</span></span></li>)}
              </ul>
            )}
          </Widget>
          <Widget title="Dirección del conector">
            <div className="flex flex-wrap items-center gap-2">
              <code className="px-3 py-2 rounded-lg bg-black/5 text-[14px] break-all">{URL_MCP}</code>
              <Btn type="button" variant="ghost" onClick={() => copiar(URL_MCP, 'url')}>{copiado === 'url' ? 'Copiada' : 'Copiar'}</Btn>
            </div>
            <ol className="list-decimal pl-5 mt-4 space-y-1.5 text-[14px] text-ink-2">
              <li>En Claude (web o app de escritorio) abre <b>Ajustes → Conectores → Añadir conector personalizado</b>.</li>
              <li>Ponle de nombre <b>La Montada</b> y pega la dirección de arriba. Deja vacíos los campos de OAuth.</li>
              <li>Pulsa <b>Conectar</b>: se abrirá esta app para que des permiso con tu usuario. Claude verá solo La Montada y con tus mismos permisos.</li>
              <li>En un chat, activa el conector y pide, por ejemplo: «Hazme el resumen semanal de La Montada».</li>
            </ol>
            <p className="text-[13px] text-ink-3 mt-3">Claude no borra nada. Antes de guardar un cambio te lo enseña, y todo lo que cambia queda en «Historial de cambios».</p>
          </Widget>

          <Widget title="Token personal (Claude Code u otros clientes)">
            <p className="text-[14px] text-ink-2 mb-3">Para clientes que no hacen el inicio de sesión de OAuth. Se usa como cabecera <code>Authorization: Bearer …</code> y dura un año.</p>
            {nuevo ? (
              <div className="rounded-xl border border-gold-500/40 bg-gold-50 p-3">
                <p className="text-[14px] font-medium mb-2">Cópialo ahora: no se volverá a mostrar.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="px-3 py-2 rounded-lg bg-white text-[13px] break-all">{nuevo}</code>
                  <Btn type="button" variant="ghost" onClick={() => copiar(nuevo, 'token')}>{copiado === 'token' ? 'Copiado' : 'Copiar'}</Btn>
                  <Btn type="button" variant="ghost" onClick={() => setNuevo(null)}>Hecho</Btn>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Nombre"><input className="input-form" placeholder="p. ej. Claude Code portátil" maxLength={80} value={nombre} onChange={(e) => setNombre(e.target.value)} /></Field>
                <Button2 onClick={crear} disabled={busy}>{busy ? 'Generando…' : 'Generar token'}</Button2>
              </div>
            )}
          </Widget>

          <Widget title={`Accesos activos (${activos.length})`}>
            {activos.length === 0 ? <p className="text-ink-3 text-[14px]">Ningún acceso activo.</p> : (
              <div>{activos.map((t) => (
                <div key={t.id} className="list-row flex-wrap">
                  <div className="list-main"><b>{t.nombre}</b><small>{t.tipo === 'oauth' ? 'Conexión de Claude' : 'Token personal'} · creado {fecha(t.created_at)} · último uso {fecha(t.ultimo_uso)} · caduca {fecha(t.expira)}</small></div>
                  <Pill tone={t.tipo === 'oauth' ? 'positive' : 'info'}>{t.tipo === 'oauth' ? 'Claude' : 'Personal'}</Pill>
                  <Btn type="button" variant="ghost" onClick={() => revocar(t)}>Revocar</Btn>
                </div>
              ))}</div>
            )}
          </Widget>
        </div>
      )}
    </div>
  );
}

const NOMBRES: Record<string, string> = {
  create_event: 'Crear evento', update_event: 'Cambiar evento', register_payment: 'Apuntar cobro', close_event: 'Cerrar evento', create_expense: 'Crear gasto', mark_expense_paid: 'Marcar gasto pagado',
  set_expense_partner: 'Socio del gasto', create_invoice_draft: 'Borrador de factura', link_invoice_to_event: 'Vincular factura', link_invoice_to_capital: 'Factura como capital', create_budget: 'Crear presupuesto',
  create_lead: 'Crear lead', update_lead: 'Cambiar lead', create_client: 'Crear cliente', update_client: 'Rellenar ficha de cliente', add_cash_balance: 'Apuntar saldo', register_partner_movement: 'Movimiento de socio', add_inventory_item: 'Alta de equipo',
  update_inventory_item: 'Cambiar equipo', dismiss_alert: 'Descartar aviso',
  delete_lead: 'Borrar lead', log_lead_contact: 'Lead: escrito hoy', crm_aviso: 'Aviso: volver a escribir', crm_ghosting: 'Lead perdido por ghosting', crm_preaviso_borrado: 'Aviso: se borran sus datos', crm_borrar_datos: 'Datos personales borrados', crm_migracion: 'CRM: paso a las listas nuevas',
};
const resumen = (v: unknown) => { if (v == null) return '—'; if (typeof v !== 'object') return String(v); return Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== null && x !== undefined && typeof x !== 'object').slice(0, 6).map(([k, x]) => `${k.replace(/_/g, ' ')}: ${x}`).join(' · '); };

function Historial() {
  const usuarios = useAuthStore((s) => s.profile);
  const [filas, setFilas] = useState<Cambio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [abierto, setAbierto] = useState<string | null>(null);
  useEffect(() => {
    let activo = true;
    void supabase.from('mcp_auditoria').select('*').order('created_at', { ascending: false }).limit(300).then(({ data, error: e }) => { if (!activo) return; if (e) setError(e.message); else setFilas((data ?? []) as Cambio[]); setCargando(false); });
    return () => { activo = false; };
  }, []);
  const quien = useMemo(() => (id: string) => (!id ? 'La app' : id === usuarios?.id ? 'Tú' : 'Otro usuario'), [usuarios]);
  return (
    <Widget title="Cambios">
      {error && <p className="text-danger-600 text-[14px]" role="alert">{error}</p>}
      {cargando ? <p className="text-ink-3 text-[14px]">Cargando…</p> : filas.length === 0 ? <p className="text-ink-3 text-[14px]">Todavía no hay cambios.</p> : (
        <div>{filas.map((f) => (
          <div key={f.id} className="list-row flex-wrap cursor-pointer" onClick={() => setAbierto(abierto === f.id ? null : f.id)}>
            <div className="list-main"><b>{NOMBRES[f.herramienta] ?? f.herramienta}</b><small>{fecha(f.created_at)} · {quien(f.user_id)} vía {f.via} · {f.entidad}{f.entidad_id ? ` ${f.entidad_id}` : ''}</small>
              {abierto === f.id ? (
                <div className="grid sm:grid-cols-2 gap-2 mt-2 text-[12px]">
                  <div><div className="text-ink-3 mb-1">Antes</div><pre className="whitespace-pre-wrap break-all bg-black/5 rounded-lg p-2">{JSON.stringify(f.antes, null, 1) ?? '—'}</pre></div>
                  <div><div className="text-ink-3 mb-1">Después</div><pre className="whitespace-pre-wrap break-all bg-black/5 rounded-lg p-2">{JSON.stringify(f.despues, null, 1)}</pre></div>
                </div>
              ) : <small className="block text-ink-3">{resumen(f.despues)}</small>}
            </div>
          </div>
        ))}</div>
      )}
    </Widget>
  );
}

/** Pantalla de permiso de OAuth: Claude la abre al conectar; el usuario ya ha iniciado sesión en la app. */
export function AutorizarClaude() {
  const [q] = useSearchParams();
  const perfil = useAuthStore((s) => s.profile);
  const p = { client_id: q.get('client_id') ?? '', redirect_uri: q.get('redirect_uri') ?? '', state: q.get('state'), challenge: q.get('code_challenge') ?? '', metodo: q.get('code_challenge_method') ?? 'S256', tipo: q.get('response_type') ?? '' };
  const [cliente, setCliente] = useState<{ nombre: string; redirect_uris: string[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    sessionStorage.removeItem('volverTrasLogin');
    if (p.tipo !== 'code' || !p.client_id || !p.redirect_uri || !p.challenge) { setError('Faltan datos en la petición de Claude. Vuelve a pulsar «Conectar» en Claude.'); return; }
    if (p.metodo !== 'S256') { setError('Método de seguridad no admitido (se necesita S256).'); return; }
    void supabase.rpc('mcp_cliente', { p_client_id: p.client_id }).then(({ data, error: e }) => {
      if (e || !data) return setError('Esta conexión no está registrada. Vuelve a añadir el conector en Claude.');
      const c = data as { nombre: string; redirect_uris: string[] };
      if (!c.redirect_uris.includes(p.redirect_uri)) return setError('La dirección de vuelta no coincide con la registrada.');
      setCliente(c);
    });
  }, [p.client_id, p.redirect_uri, p.challenge, p.metodo, p.tipo]);
  const volver = (params: Record<string, string>) => { const u = new URL(p.redirect_uri); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v); if (p.state) u.searchParams.set('state', p.state); window.location.assign(u.toString()); };
  const permitir = async () => {
    setBusy(true);
    const { data, error: e } = await supabase.rpc('mcp_crear_codigo', { p_client_id: p.client_id, p_redirect_uri: p.redirect_uri, p_code_challenge: p.challenge });
    if (e || !data) { setBusy(false); return setError(errorTexto(e)); }
    volver({ code: String(data) });
  };
  return (
    <div className="page-stack max-w-xl mx-auto">
      <PageHeader title="Conectar Claude con La Montada" />
      <Widget title={cliente ? `${cliente.nombre} quiere acceder` : 'Permiso'}>
        {error ? <p className="text-danger-600 text-[14px]" role="alert">{error}</p> : !cliente ? <p className="text-ink-3 text-[14px]">Comprobando…</p> : (
          <>
            <p className="text-[14px] text-ink-2">Con tu usuario <b>{perfil?.nombre ?? perfil?.email}</b>, Claude podrá:</p>
            <ul className="list-disc pl-5 mt-2 space-y-1 text-[14px] text-ink-2">
              <li>Ver los datos de <b>La Montada</b> que tú puedes ver (eventos, cobros, gastos, facturas, caja, reparto, CRM, inventario).</li>
              <li>Crear y cambiar registros con tus mismos permisos, enseñándote antes el cambio. <b>No puede borrar nada.</b></li>
              <li>Todo lo que cambie quedará en el Historial de «Conectar con Claude», donde puedes revocar el acceso cuando quieras.</li>
            </ul>
            <div className="flex gap-2 mt-5">
              <Button2 onClick={permitir} disabled={busy}>{busy ? 'Conectando…' : 'Permitir'}</Button2>
              <Btn type="button" variant="ghost" onClick={() => volver({ error: 'access_denied' })}>Cancelar</Btn>
            </div>
          </>
        )}
      </Widget>
    </div>
  );
}
