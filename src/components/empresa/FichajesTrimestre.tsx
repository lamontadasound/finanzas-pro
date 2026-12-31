import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Send } from 'lucide-react';
import { Btn, Pill } from '../kit';
import { supabase } from '../../lib/supabase';
import { llamarCRM } from '../../lib/crmApi';
import { enlaceDoc, type DocEmpresa } from '../../lib/empresaDocs';
import { anterior, correoFichaje, horas, nombreTrimestre, ultimoTerminado, type FichajeTrimestre } from '../../lib/fichajes';
import { useConfirmStore } from '../../store/useConfirmStore';
import type { Trabajador } from '../../lib/contratoTrabajador';

const dia = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

/** Fichajes de la app de stock, por trimestre: se prepara el PDF de cada uno y se envía cuando se da el OK. */
export function FichajesTrimestre({ trabajadores, onFicha }: { trabajadores: Trabajador[]; onFicha: (t: Trabajador) => void }) {
  const confirm = useConfirmStore((s) => s.show);
  const ultimo = ultimoTerminado(new Date().toLocaleDateString('en-CA')), opciones = [ultimo];
  while (opciones.length < 4) opciones.push(anterior(opciones[opciones.length - 1]));
  const [t, setT] = useState(ultimo), [filas, setFilas] = useState<FichajeTrimestre[] | null>(null);
  const [aviso, setAviso] = useState<{ mal: boolean; texto: string } | null>(null), [ocupado, setOcupado] = useState('');
  const cargar = useCallback(async () => {
    const { data, error } = await supabase.from('fichajes_trimestre').select('*').eq('trimestre', t);
    if (error) { setFilas([]); setAviso({ mal: true, texto: 'No se han podido cargar los fichajes.' }); return; }
    setFilas(data as FichajeTrimestre[]);
  }, [t]);
  useEffect(() => { void cargar(); }, [cargar]);
  const hacer = async (que: string, f: () => Promise<{ mal: boolean; texto: string } | null>) => {
    if (ocupado) return;
    setOcupado(que); setAviso(null);
    try { setAviso(await f()); await cargar(); } catch (e) { setAviso({ mal: true, texto: (e as Error).message }); }
    setOcupado('');
  };
  const preparar = () => hacer('preparar', async () => {
    const r = await llamarCRM<{ preparados: string[]; sinFicha: string[] }>('fichajes_preparar', { trimestre: t });
    const falta = r.sinFicha.length ? ` ${r.sinFicha.join(', ')} ${r.sinFicha.length === 1 ? 'tiene' : 'tienen'} fichajes en stock pero no ${r.sinFicha.length === 1 ? 'está' : 'están'} en Trabajadores: añade su ficha con el mismo nombre.` : '';
    return { mal: !!falta, texto: `${r.preparados.length ? `Preparados: ${r.preparados.join(', ')}.` : 'No hay fichajes nuevos que preparar.'}${falta}` };
  });
  const ver = (f: FichajeTrimestre) => hacer(f.id, async () => {
    const { data, error } = await supabase.from('empresa_documentos').select('*').eq('id', f.documento_id!).single();
    if (error) throw new Error('No se ha podido abrir el PDF.');
    window.location.assign(await enlaceDoc(data as DocEmpresa)); return null;
  });
  const enviar = (f: FichajeTrimestre, x: Trabajador) => confirm(`¿Enviar el PDF a ${x.nombre} (${x.email.trim()})?\n\n${correoFichaje(x.nombre, f).texto}`, () => void hacer(f.id, async () => {
    const r = await llamarCRM<{ ok: boolean; texto: string }>('fichajes_enviar', { id: f.id, repetir: !!f.enviado_en }); return { mal: !r.ok, texto: r.texto };
  }), { title: f.enviado_en ? 'Volver a enviar los fichajes' : 'Enviar los fichajes', confirmLabel: 'Enviar' });

  return <section className="widget p-5 mt-6">
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-[17px] font-semibold mr-auto">Fichajes</h2>
      <select aria-label="Trimestre" className="input-form !w-auto" value={t} disabled={!!ocupado} onChange={(e) => { setAviso(null); setFilas(null); setT(e.target.value); }}>{opciones.map((o) => <option key={o} value={o}>{nombreTrimestre(o)}</option>)}</select>
      <Btn onClick={() => void preparar()} disabled={!!ocupado}><RefreshCw size={15} />{ocupado === 'preparar' ? 'Trayendo…' : filas?.length ? 'Actualizar' : 'Traer de stock'}</Btn>
    </div>
    <p className="text-[13px] text-ink-3 mt-1">Al acabar cada trimestre se preparan solos y te aviso. Al trabajador solo le llegan cuando pulsas «Enviar».</p>
    {aviso && <div role={aviso.mal ? 'alert' : 'status'} className={`banner ${aviso.mal ? 'banner-danger' : ''} mt-3`}>{aviso.texto}</div>}
    {!filas ? <p className="text-ink-3 text-[14px] mt-3">Cargando…</p> : !filas.length ? <p className="text-ink-3 text-[14px] mt-3">Todavía no hay fichajes preparados de este trimestre.</p>
      : <div className="mt-2 divide-y">{filas.map((f) => { const x = trabajadores.find((w) => w.id === f.trabajador_id); return x && <div key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <span className="min-w-0 flex-1 basis-48"><b className="block font-medium">{x.nombre}</b><small className="block text-ink-3">{f.jornadas} {f.jornadas === 1 ? 'jornada' : 'jornadas'} · {horas(f.minutos)}{f.abiertas > 0 && ` · ${f.abiertas} sin cerrar en stock`}</small></span>
        {f.enviado_en ? <Pill tone="positive">Enviado {dia(f.enviado_en)}</Pill> : <Pill tone="warning">Sin enviar</Pill>}
        <Btn variant="ghost" disabled={!!ocupado || !f.documento_id} aria-label={`Descargar el PDF de ${x.nombre}`} onClick={() => void ver(f)}><Download size={16} />PDF</Btn>
        {x.email.trim() ? <Btn variant={f.enviado_en ? 'ghost' : 'primary'} disabled={!!ocupado || !f.documento_id} onClick={() => enviar(f, x)}><Send size={15} />{ocupado === f.id ? 'Un momento…' : f.enviado_en ? 'Reenviar' : 'Enviar'}</Btn> : <Btn onClick={() => onFicha(x)}>Poner su correo</Btn>}
      </div>; })}</div>}
  </section>;
}
