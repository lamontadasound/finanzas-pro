import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Phone, Plus, ChevronRight } from 'lucide-react';
import type { Factura, Ingreso } from '../../types';
import { cargarCRM, type FichaCRM } from '../../lib/crmSound';
import { eventoEsDe, facturaEsDe, fichaPorNombre } from '../../lib/eventoCliente';
import { supabase } from '../../lib/supabase';
import { Btn } from '../kit';
import { fmt } from '../../utils/helpers';

const FICHA = '/lineas/montada-sound/clientes';
const dia = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

/** Quién es el cliente del evento: contacto, datos fiscales, facturas y otros eventos. */
export function ClienteEvento({ ingreso, eventos, facturas, puedeEditar, puedeCrear, onEnlazar, onIrA }: {
  ingreso: Ingreso; eventos: Ingreso[]; facturas: Factura[]; puedeEditar: boolean; puedeCrear: boolean;
  onEnlazar: (clienteId: string | undefined) => Promise<boolean>; onIrA: (eventoId: string) => void;
}) {
  const [fichas, setFichas] = useState<FichaCRM[] | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [cambiando, setCambiando] = useState(false);
  useEffect(() => {
    let activo = true;
    cargarCRM().then((f) => { if (activo) setFichas(f); }).catch((e: Error) => { if (activo) setError(e.message); });
    return () => { activo = false; };
  }, []);
  const clientes = useMemo(() => (fichas ?? []).map((f) => f.cliente), [fichas]);
  const id = ingreso.clienteId ?? fichaPorNombre(ingreso.cliente, clientes)?.id;
  const ficha = fichas?.find((f) => f.cliente_id === id);

  const enlazar = async (clienteId: string | undefined) => {
    setOcupado(true); setError('');
    if (await onEnlazar(clienteId)) setCambiando(false); else setError('No se ha podido enlazar. Reintenta.');
    setOcupado(false);
  };
  const crear = async () => {
    setOcupado(true); setError('');
    try {
      const { data, error: e } = await supabase.rpc('crear_carpeta_sound', { p_nombre: ingreso.cliente.trim() });
      if (e) throw new Error('No se ha podido crear la ficha. Reintenta.');
      setFichas(await cargarCRM());
      await enlazar(String(data));
    } catch (e) { setError(e instanceof Error ? e.message : 'No se ha podido crear la ficha.'); }
    setOcupado(false);
  };

  if (!fichas) return error ? <p role="alert" className="mt-4 rounded-2xl bg-[var(--widget-2)] p-4 text-[14px] text-[#d70015]">{error}</p> : <div className="mt-4 rounded-2xl bg-[var(--widget-2)] p-4 text-[14px] text-ink-3" role="status">Cargando cliente…</div>;
  const c = ficha?.cliente;
  const suyas = c ? facturas.filter((f) => f.tipo === 'emitida' && f.estado !== 'anulada' && facturaEsDe(f, c)).sort((a, b) => b.fecha.localeCompare(a.fecha)) : [];
  const otros = c ? eventos.filter((e) => e.id !== ingreso.id && eventoEsDe(e, c, clientes)).sort((a, b) => b.fechaEvento.localeCompare(a.fechaEvento)) : [];
  return (
    <section aria-label="Cliente" className="mt-4 rounded-2xl bg-[var(--widget-2)] p-4 text-[14px]">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="font-semibold">Cliente</h3>
        {ficha && <Link to={`${FICHA}/${encodeURIComponent(ficha.cliente_id)}`} className="inline-flex items-center gap-0.5 font-semibold text-[var(--blue)]">Abrir ficha <ChevronRight size={15} /></Link>}
      </div>
      {error && <p role="alert" className="text-[#d70015] mb-2">{error}</p>}
      {c ? <>
        <p className="text-[17px] font-semibold tracking-[-0.02em]">{c.nombre}</p>
        <dl className="contact-grid mt-3">
          <div><dt>Teléfono</dt><dd>{c.telefono ? <a href={`tel:${c.telefono.replace(/[^+\d]/g, '')}`}><Phone size={14} />{c.telefono}</a> : '—'}</dd></div>
          <div><dt>Email</dt><dd>{c.email ? <a href={`mailto:${c.email}`}><Mail size={14} />{c.email}</a> : '—'}</dd></div>
          <div><dt>NIF/CIF</dt><dd className="num">{c.nifCif || '—'}</dd></div>
          <div><dt>Dirección</dt><dd>{c.direccion || '—'}</dd></div>
          {ficha.contacto_nombre && <div><dt>Contacto</dt><dd>{ficha.contacto_nombre}</dd></div>}
          {ficha.ubicacion_evento && <div><dt>Lugar</dt><dd>{ficha.ubicacion_evento}</dd></div>}
        </dl>
        {suyas.length > 0 && <div className="mt-4"><p className="text-[12px] text-ink-3 mb-1">Sus facturas</p>
          <ul className="space-y-1">{suyas.map((f) => <li key={f.id} className="flex justify-between gap-3"><span>{f.numero || 'Borrador'} · {dia(f.fecha)}</span><span className="num">{fmt(f.baseImponible)} sin IVA</span></li>)}</ul></div>}
        {otros.length > 0 && <div className="mt-4"><p className="text-[12px] text-ink-3 mb-1">Sus otros eventos</p>
          <ul className="space-y-1">{otros.map((e) => <li key={e.id}><button type="button" className="w-full flex justify-between gap-3 text-left hover:underline" onClick={() => onIrA(e.id)}><span>{e.concepto}</span><span className="text-ink-3 shrink-0">{dia(e.fechaEvento)}</span></button></li>)}</ul></div>}
      </> : <p className="text-ink-3">«{ingreso.cliente}» todavía no tiene ficha en la Base de datos.</p>}
      {puedeEditar && (c && !cambiando
        ? <button type="button" className="mt-4 text-[13px] underline text-ink-3" onClick={() => setCambiando(true)}>Cambiar cliente</button>
        : <div className="mt-3 flex flex-wrap items-center gap-2">
          <select aria-label="Enlazar con una ficha" className="input-form flex-1 min-w-[200px]" disabled={ocupado} value={ingreso.clienteId ?? ''} onChange={(e) => void enlazar(e.target.value || undefined)}>
            <option value="">Elegir de la Base de datos…</option>
            {[...clientes].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
          {!c && puedeCrear && <Btn disabled={ocupado} onClick={() => void crear()}><Plus size={15} strokeWidth={2.4} />Crear ficha</Btn>}
          {cambiando && <Btn variant="ghost" onClick={() => setCambiando(false)}>Cancelar</Btn>}
        </div>)}
    </section>
  );
}
