// Ajustes → CRM: carpeta «Ventas» del correo (leads automáticos), modo revisión, turnos y lista de ignorados.
// Apartado nuevo: no cambia la pantalla del CRM.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FolderSync, Send } from 'lucide-react';
import { PageHeader, Btn, FormGroup, Pill, ToggleCard, Metric } from '../../components/kit';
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
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [aviso, setAviso] = useState('');
  const [prueba, setPrueba] = useState<Record<string, any> | null>(null);
  const hoy = leadToday();

  useEffect(() => {
    let vivo = true;
    void supabase.from('crm_config').select('automatico,automatico_desde,modo_revision,revision_desde,responsables,ignorar,carpeta_leida_en,carpeta_resultado').eq('id', 1).maybeSingle().then(({ data, error: e }) => {
      if (!vivo) return; if (e) { setError(e.message); return; }
      const c = data as ConfigCRM | null; if (c) { setCfg(c); }
    });
    if (edit) void llamarCRM<AjustesEntrada>('ajustes_entrada').then((r) => vivo && setSrv(r), (e: Error) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [edit]);

  const guardar = async (c: Partial<ConfigCRM>, ok: string) => {
    setBusy(true); setError(''); setAviso('');
    const { data, error: e } = await supabase.from('crm_config').update(c).eq('id', 1).select('automatico,automatico_desde,modo_revision,revision_desde,responsables,ignorar,carpeta_leida_en,carpeta_resultado').single();
    setBusy(false);
    if (e || !data) { setError(e?.message ?? 'No se ha podido guardar.'); return; }
    setCfg(data as ConfigCRM); setAviso(ok);
  };
  const enviarPrueba = async () => {
    setBusy(true); setError(''); setPrueba(null);
    try {
      setPrueba(await llamarCRM<Record<string, any>>('probar_correo', {}));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const leerCarpeta = async (encendido = cfg?.automatico) => {
    setBusy(true); setError('');
    try {
      const x = await llamarCRM<{ modo: string; total?: number; clientes?: string | null; carpetas?: string[]; primera?: boolean; terminado?: boolean; nuevos?: number; leads?: number; anadidos?: number; errores?: number }>('leer_carpeta', {});
      setAviso(x.modo === 'comprobar' ? `Conexión correcta con info@: ${x.total} correos en la bandeja de entrada. ${x.clientes ? `Carpeta de clientes: «${x.clientes}».` : `No hay carpeta «Ventas» ni «Leads». Carpetas: ${(x.carpetas ?? []).join(', ')}.`} No se ha leído ninguno.`
        : x.primera ? 'Listo: a partir de ahora los clientes que escriban a info@ entran solos en el CRM. Lo que ya había no se importa.'
          : `${x.nuevos ? `${x.nuevos} correos nuevos: ${x.leads} leads creados, ${x.anadidos} añadidos a leads que ya existían${x.errores ? `, ${x.errores} con error` : ''}.` : 'No hay correos nuevos.'}${x.terminado ? '' : ' Quedan más: vuelve a pulsar.'}`);
      if (encendido) { const { data } = await supabase.from('crm_config').select('carpeta_leida_en,carpeta_resultado').eq('id', 1).single(); if (data) setCfg((c) => c && { ...c, ...data }); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (!cfg) return <div><PageHeader title="Ajustes del CRM" /><p role="status" className="text-ink-3">{error || 'Cargando…'}</p></div>;
  const finRevision = cfg.revision_desde ? sumarDias(cfg.revision_desde, 7) : null;
  return <div>
    <PageHeader title="Ajustes del CRM"><Link to={RUTA} className="btn btn-ghost"><ArrowLeft size={16} />Volver al CRM</Link></PageHeader>
    {error && <div role="alert" className="banner banner-danger mb-4">{error}</div>}
    {aviso && <p role="status" className="text-[14px] text-ink-2 mb-4">{aviso}</p>}

    <FormGroup title="CRM automático">
      <div className="field field-wide">
        <ToggleCard label={cfg.automatico ? `Encendido desde el ${corta(cfg.automatico_desde ?? hoy)}` : 'Apagado'} checked={cfg.automatico} onChange={(v) => {
          if (!edit || busy) return;
          if (v && !window.confirm('¿Encender el CRM automático? Los clientes que escriban a info@ entrarán solos como leads y empezarán los avisos (en modo revisión no avisa hasta aprobar cada lead).')) return;
          void guardar(v ? { automatico: true, automatico_desde: hoy, ...(cfg.modo_revision && !cfg.revision_desde && { revision_desde: hoy }) } : { automatico: false }, v ? 'CRM automático encendido.' : 'CRM automático apagado.').then(() => { if (v && srv?.buzon) void leerCarpeta(true); });
        }}>
          <p className="text-[13.5px] text-ink-2">Cada 5 minutos se mira info@lamontada.es, sin ningún ordenador encendido, y los clientes nuevos entran como leads. Los avisos salen a las 19:00 si nadie ha contactado, a las 10:00 del día siguiente, a los 7 días y en el resumen de las 9:00.</p>
        </ToggleCard>
        {!cfg.automatico && <p className="text-[13px] text-ink-3 mt-2">Apagado: no se lee el correo y no avisa a nadie.</p>}
      </div>
    </FormGroup>

    <FormGroup title="Correo info@">
      <div className="field field-wide text-[13.5px] text-ink-2 space-y-1.5">
        <p>Se leen la bandeja de entrada y la carpeta «Ventas» (o «Leads»). Si un cliente no entra solo, muévelo a esa carpeta y entrará. El correo se queda como está: no borra, no mueve y no marca nada como leído.</p>
        <p>Cada lead lleva apuntado por dónde entró: Bodas.net, web, Instagram, anuncios o correo.</p>
        <p className="text-ink-3">{cfg.carpeta_resultado?.fallo ? `La última lectura falló: ${cfg.carpeta_resultado.fallo}` : cfg.carpeta_leida_en ? `Última lectura: ${new Date(cfg.carpeta_leida_en).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' })} · ${cfg.carpeta_resultado?.nuevos ?? 0} correos nuevos, ${cfg.carpeta_resultado?.leads ?? 0} leads creados.` : 'Aún no se ha leído ninguna vez.'}</p>
      </div>
      {srv && <div className="field field-wide flex flex-wrap gap-2">
        <Pill tone={srv.buzon ? 'positive' : 'warning'}>{srv.buzon ? 'Buzón configurado' : 'Falta la contraseña del buzón en Vercel (CORREO_CLAVE)'}</Pill>
        <Pill tone={srv.ia ? 'positive' : 'neutral'}>{srv.ia ? 'IA lista' : 'Sin IA: solo entran solos Bodas.net, la web, los anuncios de Meta y quien ya es un lead'}</Pill>
      </div>}
      {edit && srv?.buzon && <div className="field field-wide"><Btn variant="primary" disabled={busy} onClick={() => void leerCarpeta()}><FolderSync size={15} />{cfg.automatico ? 'Leer el correo ahora' : 'Comprobar la conexión'}</Btn></div>}
      {edit && <div className="field field-wide">
        <Btn disabled={busy} onClick={() => void enviarPrueba()}><Send size={15} />Probar con un ejemplo inventado</Btn>
        {prueba && <div className="mt-3 rounded-xl bg-black/[.03] p-3 text-[13.5px]">
          <div className="flex flex-wrap items-center gap-2 mb-1">{prueba.resultado && RESULTADOS[prueba.resultado as keyof typeof RESULTADOS] && <Pill tone={RESULTADOS[prueba.resultado as keyof typeof RESULTADOS][1]}>{RESULTADOS[prueba.resultado as keyof typeof RESULTADOS][0]}</Pill>}{prueba.canal && <span className="text-ink-3">Canal: {prueba.canal}</span>}<Pill tone="info">Ejemplo · no se ha guardado</Pill></div>
          <p>{prueba.motivo}</p>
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

    <p className="text-[13px] text-ink-3 mt-4"><Link to={`${RUTA}/correos`} className="underline">Ver los correos recibidos</Link></p>
  </div>;
}
