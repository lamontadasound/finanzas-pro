// Panel «Correos recibidos»: cada correo de la entrada automática con su resultado.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Paperclip, Settings } from 'lucide-react';
import { PageHeader, Btn, Chips, Pill } from '../../components/kit';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import { llamarCRM, RESULTADOS, type FilaCorreoCRM } from '../../lib/crmApi';

const RUTA = '/lineas/montada-sound/crm';
type Filtro = 'todos' | FilaCorreoCRM['resultado'];
const fecha = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function CrmCorreos() {
  const edit = useAuthStore((s) => s.canEditLinea('montada_sound')), create = useAuthStore((s) => s.canCreateLinea('montada_sound'));
  const navegar = useNavigate();
  const [filas, setFilas] = useState<FilaCorreoCRM[] | null>(null), [filtro, setFiltro] = useState<Filtro>('todos'), [abierto, setAbierto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [aviso, setAviso] = useState('');
  useEffect(() => {
    let vivo = true;
    void supabase.from('crm_correos').select('*').order('recibido_en', { ascending: false }).limit(300).then(({ data, error: e }) => { if (vivo) { if (e) setError(e.message); setFilas((data ?? []) as FilaCorreoCRM[]); } });
    return () => { vivo = false; };
  }, []);
  const reprocesar = async (f: FilaCorreoCRM) => {
    setBusy(true); setError(''); setAviso('');
    try {
      const r = await llamarCRM<{ resultado: string; motivo: string }>('reprocesar', { id: f.id });
      const { data } = await supabase.from('crm_correos').select('*').eq('id', f.id).single();
      if (data) setFilas((xs) => xs!.map((x) => (x.id === f.id ? data as FilaCorreoCRM : x)));
      setAviso(r.motivo);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  if (!filas) return <div><PageHeader title="Correos recibidos" /><p role="status" className="text-ink-3">{error || 'Cargando…'}</p></div>;
  const cuenta = (r: Filtro) => (r === 'todos' ? filas.length : filas.filter((f) => f.resultado === r).length);
  const lista = filtro === 'todos' ? filas : filas.filter((f) => f.resultado === filtro);
  const opciones: Filtro[] = ['todos', 'lead_creado', 'actividad', 'ignorado', 'error', 'pendiente'];
  return <div>
    <PageHeader title="Correos recibidos">
      <Link to={RUTA} className="btn btn-ghost"><ArrowLeft size={16} />CRM</Link>
      <Link to={`${RUTA}/ajustes`} className="btn btn-secondary"><Settings size={16} />Ajustes</Link>
    </PageHeader>
    {error && <div role="alert" className="banner banner-danger mb-4">{error}</div>}
    {aviso && <p role="status" className="text-[14px] text-ink-2 mb-4">{aviso}</p>}
    <div className="mb-3"><Chips label="Ver" value={filtro} onChange={setFiltro} options={opciones.filter((o) => o === 'todos' || cuenta(o) > 0).map((o) => ({ value: o, label: <>{o === 'todos' ? 'Todos' : RESULTADOS[o][0]} <span className="opacity-60 num">{cuenta(o)}</span></> }))} /></div>
    <div className="widget" style={{ padding: 0 }}>
      {!lista.length ? <p className="p-6 text-ink-3">{filas.length ? 'No hay correos aquí.' : 'Aún no se ha leído ningún correo. Cada noche a las 22:00 entran los nuevos de la carpeta «Ventas».'}</p> : lista.map((f) => {
        const [txt, tono] = RESULTADOS[f.resultado], open = abierto === f.id;
        return <div key={f.id} className="border-b border-black/[.06] last:border-b-0">
          <button type="button" className="list-row w-full text-left" style={{ borderBottom: 0 }} aria-expanded={open} onClick={() => setAbierto(open ? null : f.id)}>
            <span className="list-main"><b>{f.asunto || '(sin asunto)'}</b><small>{[fecha(f.recibido_en), f.de_nombre || f.de, f.canal, f.motivo].filter(Boolean).join(' · ')}</small></span>
            {f.adjuntos?.length > 0 && <Paperclip size={15} className="text-ink-3 mr-2" aria-label={`${f.adjuntos.length} adjuntos`} />}
            <Pill tone={tono}>{txt}</Pill>
            <ChevronDown size={16} className={`ml-2 text-ink-3 ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && <div className="px-4 pb-4">
            <p className="text-[12.5px] text-ink-3 mb-2">De: {f.de_nombre ? `${f.de_nombre} <${f.de}>` : f.de}{f.adjuntos?.length ? ` · Adjuntos: ${f.adjuntos.map((a) => a.nombre).join(', ')}` : ''}{f.intentos > 1 ? ` · Procesado ${f.intentos} veces` : ''}</p>
            <pre className="whitespace-pre-wrap text-[13px] bg-black/[.03] rounded-xl p-3 max-h-80 overflow-auto font-sans">{f.texto || '(vacío)'}</pre>
            <div className="flex flex-wrap gap-2 mt-3">
              {f.lead_id && <Btn onClick={() => navegar(`${RUTA}?lead=${f.lead_id}`)}>Ver el lead</Btn>}
              {create && !f.lead_id && <Btn onClick={() => navegar(`${RUTA}?desde_correo=${f.id}`)}>Crear lead a mano</Btn>}
              {edit && f.resultado !== 'lead_creado' && f.resultado !== 'actividad' && <Btn variant="ghost" disabled={busy} onClick={() => void reprocesar(f)}>Reprocesar</Btn>}
            </div>
          </div>}
        </div>;
      })}
    </div>
  </div>;
}
