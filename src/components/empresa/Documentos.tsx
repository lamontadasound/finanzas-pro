import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { Btn, Pill } from '../kit';
import { LimitedList } from '../kit/LimitedList';
import { useConfirmStore } from '../../store/useConfirmStore';
import { ACEPTA, borrarDoc, cargarDocs, enlaceDoc, estadoCaducidad, subirDoc, type DocEmpresa } from '../../lib/empresaDocs';

const fecha = (f: string) => new Date(f.length === 10 ? `${f}T12:00:00` : f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const peso = (n: number) => (n > 1048576 ? `${(n / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Subir, buscar, descargar y borrar documentos (de la empresa o de un trabajador). */
export function Documentos({ trabajadorId = null, categorias, puedeSubir, puedeBorrar }: { trabajadorId?: string | null; categorias: string[]; puedeSubir: boolean; puedeBorrar: boolean }) {
  const confirm = useConfirmStore((s) => s.show), input = useRef<HTMLInputElement>(null);
  const [docs, setDocs] = useState<DocEmpresa[] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState('');
  const [cat, setCat] = useState('Todos'), [q, setQ] = useState(''), [nueva, setNueva] = useState(categorias[0]), [caduca, setCaduca] = useState('');
  const hoy = new Date().toLocaleDateString('en-CA');
  const cargar = useCallback(async () => { try { setDocs(await cargarDocs(trabajadorId)); } catch (e) { setError((e as Error).message); setDocs((d) => d ?? []); } }, [trabajadorId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);
  const subir = async (fs: File[]) => {
    setError(''); const fallos: string[] = [];
    for (const [i, f] of fs.entries()) { setBusy(`Subiendo ${i + 1} de ${fs.length}…`); try { await subirDoc(f, nueva, caduca, trabajadorId); } catch (e) { fallos.push((e as Error).message); } }
    if (input.current) input.current.value = '';
    setBusy(''); setCaduca(''); if (fallos.length) setError(fallos.join(' ')); await cargar();
  };
  const abrir = async (d: DocEmpresa) => { setError(''); try { window.location.assign(await enlaceDoc(d)); } catch (e) { setError((e as Error).message); } };
  const borrar = (d: DocEmpresa) => confirm(`¿Borrar «${d.nombre}»? No se puede recuperar.`, async () => { try { await borrarDoc(d); } catch (e) { setError((e as Error).message); } await cargar(); });
  const xs = (docs ?? []).filter((d) => (cat === 'Todos' || d.categoria === cat) && d.nombre.toLocaleLowerCase('es').includes(q.toLocaleLowerCase('es')));
  return <div className="space-y-4">
    {error && <div role="alert" className="banner banner-danger">{error}</div>}
    {puedeSubir && <div className="widget p-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end">
      <label className="text-[13px] text-ink-2">Carpeta<select className="input-form w-full mt-1" value={nueva} onChange={(e) => setNueva(e.target.value)}>{categorias.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="text-[13px] text-ink-2">Caduca (si caduca)<input type="date" className="input-form w-full mt-1" value={caduca} onChange={(e) => setCaduca(e.target.value)} /></label>
      <Btn type="button" variant="primary" disabled={!!busy} onClick={() => input.current?.click()}><Upload size={15} />{busy || 'Subir documentos'}</Btn>
      <input ref={input} type="file" multiple hidden accept={ACEPTA} aria-label="Elegir documentos" onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) void subir(fs); }} />
    </div>}
    <div className="flex flex-wrap gap-2">
      <input className="input-form flex-1 min-w-40" placeholder="Buscar documento…" aria-label="Buscar documento" value={q} onChange={(e) => setQ(e.target.value)} />
      <select className="input-form" aria-label="Carpeta" value={cat} onChange={(e) => setCat(e.target.value)}><option value="Todos">Todas las carpetas</option>{categorias.map((c) => <option key={c} value={c}>{c} ({(docs ?? []).filter((d) => d.categoria === c).length})</option>)}</select>
    </div>
    {!docs ? <p className="text-ink-3 text-[14px]">Cargando…</p> : !xs.length ? <p className="text-ink-3 text-[14px]">{docs.length ? 'Ningún documento con ese filtro.' : 'Todavía no hay documentos.'}</p>
      : <div className="widget"><LimitedList key={`${cat}${q}`}>{xs.map((d) => { const c = estadoCaducidad(d.caduca, hoy); return <div key={d.id} className="list-row">
        <FileText size={18} className="text-ink-3 shrink-0" />
        <div className="list-main min-w-0"><b className="break-words font-medium">{d.nombre}</b><small>{d.categoria} · {fecha(d.created_at)} · {peso(d.tamano)}</small></div>
        {d.caduca && <Pill tone={c === 'caducado' ? 'negative' : c === 'pronto' ? 'warning' : 'neutral'}>{c === 'caducado' ? 'Caducado' : 'Caduca'} {fecha(d.caduca)}</Pill>}
        <button type="button" className="btn btn-ghost" aria-label={`Descargar ${d.nombre}`} onClick={() => void abrir(d)}><Download size={16} /></button>
        {puedeBorrar && <button type="button" className="btn btn-ghost" aria-label={`Borrar ${d.nombre}`} onClick={() => borrar(d)}><Trash2 size={16} /></button>}
      </div>; })}</LimitedList></div>}
  </div>;
}
