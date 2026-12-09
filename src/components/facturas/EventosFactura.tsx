import { useMemo, useState } from 'react';
import type { Factura, Ingreso } from '../../types';
import { sugerirEventos } from '../../lib/facturaEventos';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const norm = (s?: string) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Elegir el evento (o varios) de una factura, con sugerencias por cliente, importe y fecha. */
export function EventosFactura({ factura, eventos, value, onChange, disabled }: {
  factura: Pick<Factura, 'cliente' | 'baseImponible' | 'fecha' | 'fechaEvento'>; eventos: Ingreso[]; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean;
}) {
  const [q, setQ] = useState('');
  const sugeridos = useMemo(() => sugerirEventos(factura, eventos.filter((e) => !value.includes(e.id))), [factura, eventos, value]);
  const elegidos = eventos.filter((e) => value.includes(e.id));
  const buscados = q.trim().length >= 2 ? eventos.filter((e) => !value.includes(e.id) && norm(`${e.concepto} ${e.cliente} ${e.fechaEvento}`).includes(norm(q.trim()))).slice(0, 8) : [];
  const suma = Math.round(elegidos.reduce((a, e) => a + (e.baseImponible || 0), 0) * 100) / 100;
  const dif = Math.round(((factura.baseImponible || 0) - suma) * 100) / 100;
  const fila = (e: Ingreso, motivo?: string) => (
    <label key={e.id} className="list-row cursor-pointer">
      <input type="checkbox" disabled={disabled} checked={value.includes(e.id)} onChange={(ev) => onChange(ev.target.checked ? [...value, e.id] : value.filter((x) => x !== e.id))} />
      <span className="list-main"><b>{e.concepto}</b><small>{e.fechaEvento} · {e.cliente}{motivo ? ` · ${motivo}` : ''}</small></span>
      <span className="num text-[13px]">{eur(e.baseImponible)}</span>
    </label>
  );
  return (
    <div className="finance-card p-5 space-y-3">
      <h2 className="font-semibold">Eventos de esta factura</h2>
      {elegidos.length > 0 ? <div>{elegidos.map((e) => fila(e))}</div> : <p className="text-sm text-ink-3">Sin evento vinculado.</p>}
      {elegidos.length > 0 && <p className={`text-sm ${Math.abs(dif) > 0.01 ? 'text-[#a15c00]' : 'text-[#1f7a4d]'}`}>
        Eventos sin IVA: <b className="num">{eur(suma)}</b> · factura sin IVA: <b className="num">{eur(factura.baseImponible || 0)}</b>{Math.abs(dif) > 0.01 ? ` · diferencia ${eur(dif)}` : ' · cuadra'}
      </p>}
      {sugeridos.length > 0 && <div><p className="text-[12.5px] text-ink-3 mb-1">Sugerencias</p>{sugeridos.map((s) => fila(s.ingreso, s.motivos.join(', ')))}</div>}
      <input className="input-form" disabled={disabled} placeholder="Buscar otro evento por nombre, cliente o fecha" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar evento" />
      {buscados.length > 0 && <div>{buscados.map((e) => fila(e))}</div>}
    </div>
  );
}
