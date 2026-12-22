// Ajustes → CRM: correo de entrada (leads automáticos), modo revisión, turnos y lista de ignorados.
// Apartado nuevo: no cambia la pantalla del CRM.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Copy, Send } from 'lucide-react';
import { PageHeader, Btn, FormGroup, Field, Pill, ToggleCard, Metric } from '../../components/kit';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import { PERSONAS_CRM, sumarDias } from '../../lib/crm';
import { leadToday } from '../../lib/soundLeads';
import { llamarCRM, RESULTADOS, type AjustesEntrada, type ConfigCRM } from '../../lib/crmApi';
import { ETIQUETA_REVISAR } from '../../lib/crmEntrada';

const RUTA = '/lineas/montada-sound/crm';
const corta = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;

export function CrmAjustes() {
  const edit = useAuthStore((s) => s.canEditLinea('montada_sound'));
  const [cfg, setCfg] = useState<ConfigCRM | null>(null), [srv, setSrv] = useState<AjustesEntrada | null>(null);
  const [ignorar, setIgnorar] = useState(''), [direccion, setDireccion] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [aviso, setAviso] = useState('');
  const [prueba, setPrueba] = useState<Record<string, any> | null>(null), [verUrl, setVerUrl] = useState(false);
  const hoy = leadToday();

  useEffect(() => {
    let vivo = true;
    void supabase.from('crm_config').select('automatico,automatico_desde,modo_revision,revision_desde,responsables,ignorar,direccion_entrada').eq('id', 1).maybeSingle().then(({ data, error: e }) => {
      if (!vivo) return; if (e) { setError(e.message); return; }
      const c = data as ConfigCRM | null; if (c) { setCfg(c); setIgnorar(c.ignorar.join('\n')); setDireccion(c.direccion_entrada); }
    });
    if (edit) void llamarCRM<AjustesEntrada>('ajustes_entrada').then((r) => vivo && setSrv(r), (e: Error) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [edit]);

  const guardar = async (c: Partial<ConfigCRM>, ok: string) => {
    setBusy(true); setError(''); setAviso('');
    const { data, error: e } = await supabase.from('crm_config').update(c).eq('id', 1).select('automatico,automatico_desde,modo_revision,revision_desde,responsables,ignorar,direccion_entrada').single();
    setBusy(false);
    if (e || !data) { setError(e?.message ?? 'No se ha podido guardar.'); return; }
    setCfg(data as ConfigCRM); setAviso(ok);
  };
  const enviarPrueba = async () => {
    setBusy(true); setError(''); setPrueba(null);
    try {
      const r = await llamarCRM<Record<string, any>>('probar_correo', {});
      if (r.modo === 'real') {
        // Ha salido de verdad: se espera a que vuelva por el servicio de entrada.
        setPrueba({ ...r, motivo: 'Enviado. Esperando a que llegue…' });
        for (let i = 0; i < 20; i++) {
          await new Promise((ok) => setTimeout(ok, 3000));
          const { data } = await supabase.from('crm_correos').select('resultado,motivo,canal').eq('message_id', r.message_id).maybeSingle();
          if (data && data.resultado !== 'pendiente') { setPrueba({ ...r, ...data }); return; }
        }
        setPrueba({ ...r, resultado: 'error', motivo: 'Ha salido, pero en 1 minuto no ha llegado a la app. Revisa el reenvío y el servicio de entrada.' });
      } else setPrueba(r);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (!cfg) return <div><PageHeader title="Ajustes del CRM" /><p role="status" className="text-ink-3">{error || 'Cargando…'}</p></div>;
  const finRevision = cfg.revision_desde ? sumarDias(cfg.revision_desde, 7) : null;
  const pasos: string[] = [
    'Crea una cuenta gratuita en CloudMailin (cloudmailin.com) con el correo de La Montada. Te da una dirección del tipo algo@cloudmailin.net: no hace falta tocar el dominio.',
    'En CloudMailin → Edit Target: pega la URL de abajo y elige el formato «JSON - Normalized». Luego, en «Authorization Settings», pon el usuario y la contraseña de abajo. Guarda.',
    'Copia aquí la dirección que te da CloudMailin y pulsa «Guardar dirección».',
    'En Hostinger: hPanel → Correos → lamontada.es → Reenvíos (Forwarders) → Crear reenvío. De: el buzón donde llegan los clientes (p. ej. info@lamontada.es). A: la dirección de CloudMailin. Guarda. No hace falta la contraseña del correo.',
    'Comprueba que los correos siguen llegando también a vuestro buzón (el reenvío deja una copia) y pulsa «Enviar correo de prueba».',
  ];
  return <div>
    <PageHeader title="Ajustes del CRM"><Link to={RUTA} className="btn btn-ghost"><ArrowLeft size={16} />Volver al CRM</Link></PageHeader>
    {error && <div role="alert" className="banner banner-danger mb-4">{error}</div>}
    {aviso && <p role="status" className="text-[14px] text-ink-2 mb-4">{aviso}</p>}

    <FormGroup title="CRM automático">
      <div className="field field-wide">
        <ToggleCard label={cfg.automatico ? `Encendido desde el ${corta(cfg.automatico_desde ?? hoy)}` : 'Apagado'} checked={cfg.automatico} onChange={(v) => {
          if (!edit || busy) return;
          if (v && !window.confirm('¿Encender el CRM automático? Los correos que lleguen crearán leads y empezarán los avisos (en modo revisión no avisa hasta aprobar cada lead).')) return;
          void guardar(v ? { automatico: true, automatico_desde: hoy, ...(cfg.modo_revision && !cfg.revision_desde && { revision_desde: hoy }) } : { automatico: false }, v ? 'CRM automático encendido.' : 'CRM automático apagado: los correos se guardan sin procesar.');
        }}>
          <p className="text-[13.5px] text-ink-2">Los correos que lleguen a la dirección de entrada crean o actualizan leads, y salen los avisos: el mismo día (19:00), al día siguiente (10:00), a los 7 días y el resumen de las 9:00.</p>
        </ToggleCard>
        {!cfg.automatico && <p className="text-[13px] text-ink-3 mt-2">Apagado: los correos que lleguen se guardan en «Correos recibidos» sin procesar y no avisa a nadie.</p>}
      </div>
    </FormGroup>

    <FormGroup title="Correo de entrada">
      <Field label="Dirección de entrada" wide hint="La que da el servicio de entrada. Hostinger reenvía aquí los correos de los clientes.">
        <input className="input-form" type="email" placeholder="algo@cloudmailin.net" value={direccion} disabled={!edit} onChange={(e) => setDireccion(e.target.value)} />
      </Field>
      {edit && <div className="field field-wide"><Btn disabled={busy || direccion.trim() === cfg.direccion_entrada} onClick={() => void guardar({ direccion_entrada: direccion.trim() }, 'Dirección de entrada guardada.')}>Guardar dirección</Btn></div>}
      {srv?.admin && srv.webhook && <div className="field field-wide">
        <span className="field-label">Datos para CloudMailin (la contraseña no se comparte)</span>
        <dl className="space-y-1.5 text-[13px]">{([['URL', srv.webhook.url], ['Usuario', srv.webhook.usuario], ['Contraseña', srv.webhook.clave]] as const).map(([k, v]) => <div key={k} className="flex flex-wrap items-center gap-2">
          <dt className="w-20 text-ink-3">{k}</dt>
          <dd className="break-all">{k === 'Contraseña' && !verUrl ? '••••••••••••' : v}</dd>
          {k === 'Contraseña' && <Btn variant="ghost" onClick={() => setVerUrl((x) => !x)}>{verUrl ? 'Ocultar' : 'Mostrar'}</Btn>}
          <Btn variant="ghost" aria-label={`Copiar ${k}`} onClick={() => void navigator.clipboard.writeText(v).then(() => setAviso(`${k}: copiado.`), () => setError('No se ha podido copiar.'))}><Copy size={15} />Copiar</Btn>
        </div>)}</dl>
      </div>}
      {srv && !srv.admin && <p className="field field-wide text-[13px] text-ink-3">Los datos de conexión solo los ve quien administra la app.</p>}
      <div className="field field-wide">
        <span className="field-label">Pasos</span>
        <ol className="list-decimal pl-5 text-[13.5px] text-ink-2 space-y-1.5">{pasos.map((p) => <li key={p}>{p}</li>)}</ol>
        <p className="text-[12.5px] text-ink-3 mt-2">Solo llegan los correos que entran: vuestras respuestas no pasan por aquí. Por eso cada lead tiene «Contactado hoy» y «Escrito hoy».</p>
      </div>
      {srv && <div className="field field-wide flex flex-wrap gap-2">
        <Pill tone={srv.ia ? 'positive' : 'warning'}>{srv.ia ? 'IA lista' : 'Falta la clave de la IA (ANTHROPIC_API_KEY)'}</Pill>
        <Pill tone={srv.correo ? 'positive' : 'warning'}>{srv.correo ? 'Correo de avisos listo' : 'Avisos por correo sin configurar (CORREO_USUARIO / CORREO_CLAVE)'}</Pill>
        <Pill tone={cfg.direccion_entrada ? 'positive' : 'warning'}>{cfg.direccion_entrada ? 'Dirección guardada' : 'Falta la dirección de entrada'}</Pill>
      </div>}
      {edit && <div className="field field-wide">
        <Btn variant="primary" disabled={busy} onClick={() => void enviarPrueba()}><Send size={15} />Enviar correo de prueba</Btn>
        {prueba && <div className="mt-3 rounded-xl bg-black/[.03] p-3 text-[13.5px]">
          <div className="flex flex-wrap items-center gap-2 mb-1">{prueba.resultado && RESULTADOS[prueba.resultado as keyof typeof RESULTADOS] && <Pill tone={RESULTADOS[prueba.resultado as keyof typeof RESULTADOS][1]}>{RESULTADOS[prueba.resultado as keyof typeof RESULTADOS][0]}</Pill>}{prueba.canal && <span className="text-ink-3">Canal: {prueba.canal}</span>}{prueba.modo === 'simulado' && <Pill tone="info">Simulado · no se ha guardado</Pill>}</div>
          <p>{prueba.motivo}</p>
          {prueba.modo === 'simulado' && <p className="text-ink-3 mt-1">No ha salido un correo de verdad: {prueba.motivo_simulado}. Se ha pasado el ejemplo por el mismo proceso.</p>}
          {prueba.datos && <p className="text-ink-3 mt-1">Datos leídos: {[prueba.datos.nombre, prueba.datos.telefono, prueba.datos.email, prueba.datos.fechaEvento && corta(prueba.datos.fechaEvento), prueba.datos.zona, prueba.datos.invitados && `${prueba.datos.invitados} invitados`, (prueba.datos.servicios ?? []).join(', ')].filter(Boolean).join(' · ')}{prueba.revisar?.length ? ` · Revisar: ${prueba.revisar.map((k: string) => ETIQUETA_REVISAR[k] ?? k).join(', ')}` : ''}</p>}
        </div>}
      </div>}
    </FormGroup>

    <FormGroup title="Modo revisión">
      <div className="field field-wide">
        <ToggleCard label={cfg.modo_revision ? 'Activo: los leads nuevos esperan «Aprobar» o «Corregir»' : 'Automático: los leads nuevos avisan al momento'} checked={cfg.modo_revision} onChange={(v) => { if (edit && !busy) void guardar({ modo_revision: v, ...(v && !cfg.revision_desde && { revision_desde: hoy }) }, v ? 'Modo revisión activado.' : 'Modo automático: los leads nuevos ya avisan.'); }}>
          <p className="text-[13.5px] text-ink-2">Los leads creados desde un correo quedan en «Pendiente de revisar» y no avisan a nadie hasta que alguien pulse «Aprobar» o «Corregir». Cada mañana llega a Julia el informe del día anterior.{finRevision && ` Recomendado hasta el ${corta(finRevision)}.`}</p>
        </ToggleCard>
      </div>
      {srv && <div className="field field-wide grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Aprobados sin cambios" value={srv.revision.aprobados_sin_cambios_pct ?? 0} kind="count" foot={srv.revision.revisados ? `de ${srv.revision.revisados} revisados (%)` : 'Aún ninguno revisado'} />
        <Metric label="Correos hoy" value={srv.revision.recibidos} kind="count" />
        <Metric label="Leads creados hoy" value={srv.revision.leads_creados} kind="count" />
        <Metric label="Errores hoy" value={srv.revision.errores} kind="count" tone={srv.revision.errores ? 'negative' : 'neutral'} />
      </div>}
    </FormGroup>

    <FormGroup title="Asignación por turnos">
      <div className="field field-wide">
        <span className="field-label">Responsables activos (en este orden)</span>
        <div className="chips" role="group" aria-label="Responsables activos">{PERSONAS_CRM.map((p) => { const on = cfg.responsables.includes(p); return <button key={p} type="button" className="chip" aria-pressed={on} aria-checked={on} role="checkbox" disabled={!edit || busy} onClick={() => void guardar({ responsables: on ? cfg.responsables.filter((x) => x !== p) : PERSONAS_CRM.filter((x) => x === p || cfg.responsables.includes(x)) }, `${p} ${on ? 'ya no recibe' : 'recibe'} leads por turno.`)}>{p}</button>; })}</div>
        <span className="field-hint">{cfg.responsables.length ? 'Cada lead nuevo va al siguiente de la lista. Cualquiera puede quedárselo con «Me lo quedo».' : 'Sin responsables: los leads entran sin asignar y avisan a todos hasta que alguien pulse «Me lo quedo».'}</span>
      </div>
    </FormGroup>

    <FormGroup title="Correos que se ignoran">
      <Field label="Remitentes y asuntos (uno por línea)" wide hint="Un trozo del remitente (dominio o dirección), o «asunto:» y un texto del asunto. Además se ignoran solos el spam, las newsletters, los avisos automáticos y nuestros propios correos.">
        <textarea className="input-form" rows={8} value={ignorar} disabled={!edit} onChange={(e) => setIgnorar(e.target.value)} />
      </Field>
      {edit && <div className="field field-wide"><Btn disabled={busy} onClick={() => void guardar({ ignorar: [...new Set(ignorar.split('\n').map((x) => x.trim()).filter(Boolean))] }, 'Lista de ignorados guardada.')}>Guardar lista</Btn></div>}
    </FormGroup>
    <p className="text-[13px] text-ink-3 mt-4"><Link to={`${RUTA}/correos`} className="underline">Ver los correos recibidos</Link></p>
  </div>;
}
