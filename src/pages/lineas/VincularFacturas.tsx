import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Widget, Btn, Segmented } from '../../components/kit';
import { useStore } from '../../store/useStore';
import { useAuthStore } from '../../store/useAuthStore';
import { lineaDeIngreso } from '../../lib/contabilidad';
import { resolveLinea } from '../../config/resolveLinea';
import { sugerirEventos } from '../../lib/facturaEventos';
import { facturasDeCapital } from '../../lib/aportaciones';
import { guardarEnlacesFactura, useFacturasPorEvento } from '../../hooks/useFacturasPorEvento';
import type { Factura } from '../../types';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const norm = (s?: string) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Vincular las facturas emitidas de La Montada con sus eventos, con sugerencias por cliente e importe. */
export function VincularFacturas() {
  const facturas = useStore((s) => s.facturas);
  const ingresos = useStore((s) => s.ingresos);
  const canEdit = useAuthStore((s) => s.canEditLinea('montada_sound'));
  const fpe = useFacturasPorEvento();
  const [vista, setVista] = useState<'sin' | 'todas'>('sin');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [buscar, setBuscar] = useState<Record<string, string>>({});
  const eventos = useMemo(() => ingresos.filter((i) => lineaDeIngreso(i) === 'montada_sound' && i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto'), [ingresos]);
  const capital = facturasDeCapital(useStore.getState().movimientosSocios);
  const enlazadas = (f: Factura) => fpe.enlaces.filter((e) => e.factura_id === f.id).map((e) => e.ingreso_id);
  const lista = facturas
    .filter((f) => f.tipo === 'emitida' && f.estado !== 'borrador' && f.estado !== 'anulada' && resolveLinea(f) === 'montada_sound' && !capital.has(f.id))
    .filter((f) => vista === 'todas' || enlazadas(f).length === 0)
    .sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''));

  const cambiar = async (f: Factura, ids: string[]) => {
    setBusy(f.id); setError('');
    try { await guardarEnlacesFactura(f.id, ids); } catch (e) { setError(e && typeof e === 'object' && 'message' in e ? String(e.message) : 'No se pudo guardar.'); } finally { setBusy(null); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Vincular facturas"><Link className="btn btn-secondary" to="/lineas/montada-sound/generar-facturas">Volver a Facturas</Link></PageHeader>
      <Segmented id="vincular-vista" value={vista} onChange={setVista} options={[{ value: 'sin' as const, label: 'Sin evento' }, { value: 'todas' as const, label: 'Todas' }]} />
      {error && <div role="alert" className="banner banner-danger">{error}</div>}
      {!fpe.listo ? <p className="text-ink-3">Cargando…</p> : lista.length === 0 ? <Widget><p>{vista === 'sin' ? 'Todas las facturas tienen su evento.' : 'No hay facturas emitidas.'}</p></Widget> : lista.map((f) => {
        const ids = enlazadas(f);
        const sug = sugerirEventos(f, eventos.filter((e) => !ids.includes(e.id)), 3);
        const q = buscar[f.id] ?? '';
        const encontrados = q.trim().length >= 2 ? eventos.filter((e) => !ids.includes(e.id) && norm(`${e.concepto} ${e.cliente} ${e.fechaEvento}`).includes(norm(q.trim()))).slice(0, 6) : [];
        const fila = (id: string, extra?: string, quitar = false) => {
          const e = eventos.find((x) => x.id === id) ?? ingresos.find((x) => x.id === id);
          if (!e) return null;
          return (
            <div key={id} className="list-row">
              <span className="list-main"><b>{e.concepto}</b><small>{e.fechaEvento} · {e.cliente} · {eur(e.baseImponible)} sin IVA{extra ? ` · ${extra}` : ''}</small></span>
              {canEdit && <Btn type="button" variant={quitar ? 'ghost' : 'secondary'} disabled={busy === f.id} onClick={() => void cambiar(f, quitar ? ids.filter((x) => x !== id) : [...ids, id])}>{quitar ? 'Quitar' : 'Vincular'}</Btn>}
            </div>
          );
        };
        return (
          <Widget key={f.id} title={`Factura ${f.numero} · ${f.cliente}`} action={<span className="num text-[13px] text-ink-3">{f.fecha} · {eur(f.baseImponible)} sin IVA</span>}>
            {ids.length > 0 && <div className="mb-2">{ids.map((id) => fila(id, undefined, true))}</div>}
            {sug.length > 0 ? <><p className="text-[12.5px] text-ink-3">Sugerencias</p>{sug.map((s) => fila(s.ingreso.id, s.motivos.join(', ')))}</> : ids.length === 0 && <p className="text-[13px] text-ink-3">Sin sugerencias claras: búscalo.</p>}
            <input className="input-form mt-2" placeholder="Buscar evento por nombre, cliente o fecha" aria-label={`Buscar evento para la factura ${f.numero}`} value={q} onChange={(e) => setBuscar((b) => ({ ...b, [f.id]: e.target.value }))} />
            {encontrados.map((e) => fila(e.id))}
          </Widget>
        );
      })}
    </div>
  );
}
