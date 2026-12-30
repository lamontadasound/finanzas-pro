import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { PageHeader, Segmented, Btn } from '../../components/kit';
import { CajaSwitch } from '../../components/kit/CajaSwitch';
import { useStore } from '../../store/useStore';
import { supabase } from '../../lib/supabase';
import { resolveLinea } from '../../config/resolveLinea';
import { useCuentasCaja } from '../../hooks/useCuentasCaja';
import { sociosMontada } from '../../lib/sociosTrabajo';
import { SUBLINEAS, type SublineaId } from '../../lib/sublineas';
import { construirMovimientos, construirPendientes, conSaldo, filtrarMovimientos, totalesMov, etiquetaSublinea, type Movimiento, type FiltroMov, type TipoMov } from '../../lib/movimientos';
import { trimestreDe, trimestre } from '../../lib/repartoTrimestre';
import { ingresosDeCapital } from '../../lib/aportaciones';

const m = '/lineas/montada-sound';
const eur = (v: number) => v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const hoy = () => new Date().toISOString().slice(0, 10);
const METODOS: Record<string, string> = { transferencia: 'Transferencia', tarjeta: 'Tarjeta', efectivo: 'Papel', bizum: 'Bizum', cheque: 'Cheque', otro: 'Otro' };

const rutaDe = (x: Movimiento) =>
  x.origen === 'cobro' ? `${m}/eventos?abrir=${encodeURIComponent(x.origenId)}`
    : x.origen === 'gasto_evento' ? `${m}/gastos-eventos?abrir=${encodeURIComponent(x.origenId)}`
      : x.origen === 'gasto_general' ? `${m}/gastos?abrir=${encodeURIComponent(x.origenId)}`
        : x.origen === 'inversion' ? `${m}/inversiones`
          : `${m}/reparto-socios`;

function useEstrecha() {
  const [e, setE] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches);
  useEffect(() => { const q = window.matchMedia('(max-width: 640px)'); const f = () => setE(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return e;
}

/** Libro de movimientos de La Montada, tipo hoja de cálculo. Lee de cobros, gastos y socios; no guarda nada. */
export function MontadaMovimientos() {
  const store = useStore();
  const navigate = useNavigate();
  const cuentas = useCuentasCaja();
  const estrecha = useEstrecha();
  const [pestana, setPestana] = useState<'movimientos' | 'pendientes'>('movimientos');
  const [asc, setAsc] = useState(false);
  const t0 = trimestreDe(hoy());
  const [f, setF] = useState<FiltroMov>({ desde: `${t0.year}-01-01`, hasta: `${t0.year}-12-31` });
  const [inicioCaja, setInicioCaja] = useState<{ fecha: string; importe: number } | undefined>();

  useEffect(() => {
    let vivo = true;
    // Primer saldo de Caja: el día más antiguo apuntado y la suma de los saldos de ese día.
    void supabase.from('saldos_caja').select('fecha,importe,cuenta_id').order('fecha').limit(200).then(({ data }) => {
      if (!vivo || !data?.length) return;
      const fecha = (data[0] as { fecha: string }).fecha;
      setInicioCaja({ fecha, importe: Math.round(data.filter((r) => (r as { fecha: string }).fecha === fecha).reduce((a, r) => a + Number((r as { importe: number }).importe), 0) * 100) / 100 });
    });
    return () => { vivo = false; };
  }, []);

  const datos = useMemo(() => {
    const ingresos = store.ingresos.filter((i) => resolveLinea(i) === 'montada_sound' && i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto');
    const capital = ingresosDeCapital(store.movimientosSocios);
    const ids = new Set(ingresos.map((i) => i.id));
    const socios = sociosMontada(store.socios);
    const idsSocios = new Set(store.socios.filter((s) => (s.lineaNegocio ?? 'montada_sound') === 'montada_sound').map((s) => s.id));
    const base = { ingresos, gastos: store.gastos.filter((g) => resolveLinea(g) === 'montada_sound'), gastosEvento: store.gastosEvento.filter((g) => ids.has(g.ingresoId)) };
    return {
      movs: conSaldo(construirMovimientos({ ...base, movimientosSocios: store.movimientosSocios.filter((x) => idsSocios.has(x.socioId)), socios: store.socios, facturas: store.facturas, equipo: store.equipo.filter((e) => e.area === 'montada') }), inicioCaja)
        .map((x) => (x.origen === 'cobro' && capital.has(x.origenId) ? { ...x, categoria: 'Aportación de capital' } : x)),
      pendientes: construirPendientes(base),
      socios,
    };
  }, [store.ingresos, store.gastos, store.gastosEvento, store.movimientosSocios, store.socios, store.facturas, store.equipo, inicioCaja]);

  const fuente = pestana === 'movimientos' ? datos.movs : datos.pendientes;
  const filtrados = useMemo(() => {
    const xs = filtrarMovimientos(fuente, f);
    return [...xs].sort((a, b) => (asc ? 1 : -1) * (a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id)));
  }, [fuente, f, asc]);
  const tot = totalesMov(filtrados);
  const categorias = useMemo(() => [...new Set(fuente.map((x) => x.categoria).filter(Boolean) as string[])].sort(), [fuente]);
  const nombreCuenta = (id?: string) => (id ? cuentas.find((c) => c.id === id)?.nombre ?? '—' : '');
  const set = (p: Partial<FiltroMov>) => setF((x) => ({ ...x, ...p }));
  const atajo = (k: 'mes' | 'trimestre' | 'anio' | 'todo') => {
    const d = hoy(), y = +d.slice(0, 4), mo = d.slice(5, 7);
    if (k === 'mes') set({ desde: `${y}-${mo}-01`, hasta: `${y}-${mo}-${new Date(Date.UTC(y, +mo, 0)).getUTCDate()}` });
    if (k === 'trimestre') { const t = trimestre(y, trimestreDe(d).q); set({ desde: t.inicio, hasta: t.fin }); }
    if (k === 'anio') set({ desde: `${y}-01-01`, hasta: `${y}-12-31` });
    if (k === 'todo') set({ desde: undefined, hasta: undefined });
  };

  const filasExport = () => filtrados.map((x) => ({
    Fecha: x.fecha, Tipo: x.tipo, Concepto: x.concepto, Evento: x.evento ?? '', 'Cliente o proveedor': x.contraparte ?? '', Categoría: x.categoria ?? '',
    Sublínea: etiquetaSublinea(x.sublinea), Cuenta: nombreCuenta(x.cuentaId), Método: x.metodo ? METODOS[x.metodo] ?? x.metodo : '',
    'Base sin IVA': x.tipo === 'Salida' ? -x.base : x.base, IVA: x.tipo === 'Salida' ? -x.iva : x.iva, Retención: x.retencion ?? 0, Total: x.tipo === 'Salida' ? -x.total : x.total,
    ...(pestana === 'movimientos' ? { 'Saldo acumulado': x.saldo ?? '' } : {}),
  }));
  const nombreArchivo = `${pestana === 'movimientos' ? 'Movimientos' : 'Pendientes'} La Montada ${f.desde ?? 'inicio'} a ${f.hasta ?? hoy()}`;
  const exportarXlsx = () => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasExport()), pestana === 'movimientos' ? 'Movimientos' : 'Pendientes'); XLSX.writeFile(wb, `${nombreArchivo}.xlsx`); };
  const exportarCsv = () => {
    const filas = filasExport();
    if (!filas.length) return;
    const cab = Object.keys(filas[0]);
    const celda = (v: unknown) => { const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = '﻿' + [cab.join(';'), ...filas.map((r) => cab.map((k) => celda((r as Record<string, unknown>)[k])).join(';'))].join('\r\n');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `${nombreArchivo}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
  };

  // Columnas: en el móvil, fecha, concepto y total van primero y fijos a la izquierda.
  type Col = { k: string; label: string; r?: boolean; cel: (x: Movimiento) => React.ReactNode; fija?: boolean };
  const signo = (x: Movimiento, v: number) => <span className={x.tipo === 'Entrada' ? 'text-[#1f7a4d]' : 'text-[#c0392b]'}>{x.tipo === 'Salida' ? '−' : ''}{eur(v)}</span>;
  const cols: Col[] = [
    { k: 'fecha', label: 'Fecha', cel: (x) => x.fecha, fija: true },
    { k: 'tipo', label: 'Tipo', cel: (x) => <span className={x.tipo === 'Entrada' ? 'text-[#1f7a4d]' : 'text-[#c0392b]'}>{x.tipo}</span> },
    { k: 'concepto', label: 'Concepto', cel: (x) => x.concepto, fija: true },
    { k: 'evento', label: 'Evento', cel: (x) => x.evento ?? '' },
    { k: 'contra', label: 'Cliente o proveedor', cel: (x) => x.contraparte ?? '' },
    { k: 'cat', label: 'Categoría', cel: (x) => x.categoria ?? '' },
    { k: 'sub', label: 'Sublínea', cel: (x) => etiquetaSublinea(x.sublinea) },
    { k: 'cuenta', label: 'Cuenta', cel: (x) => nombreCuenta(x.cuentaId) },
    { k: 'metodo', label: 'Método', cel: (x) => (x.metodo ? METODOS[x.metodo] ?? x.metodo : '') },
    { k: 'base', label: 'Base sin IVA', r: true, cel: (x) => signo(x, x.base) },
    { k: 'iva', label: 'IVA', r: true, cel: (x) => signo(x, x.iva) },
    ...(fuente.some((x) => x.retencion) ? [{ k: 'ret', label: 'Retención', r: true, cel: (x: Movimiento) => (x.retencion ? eur(-x.retencion) : '') }] : []),
    { k: 'total', label: 'Total', r: true, cel: (x) => <b>{signo(x, x.total)}</b>, fija: true },
    ...(pestana === 'movimientos' ? [{ k: 'saldo', label: 'Saldo acumulado', r: true, cel: (x: Movimiento) => (x.saldo === undefined ? '' : eur(x.saldo)) }] : []),
  ];
  const orden = estrecha ? [...cols.filter((c) => c.fija), ...cols.filter((c) => !c.fija)] : cols;
  const anchos: Record<string, number> = { fecha: 92, concepto: 170, total: 96 };
  const izq = (i: number) => orden.slice(0, i).reduce((a, c) => a + (anchos[c.k] ?? 0), 0);
  const fijaEn = (c: Col, i: number) => estrecha && c.fija ? { position: 'sticky' as const, left: izq(i), zIndex: 1, minWidth: anchos[c.k], maxWidth: anchos[c.k] } : undefined;

  return (
    <div className="space-y-4">
      <PageHeader title="Caja"><CajaSwitch />
        <Btn type="button" onClick={exportarXlsx} disabled={!filtrados.length}>Exportar a Excel</Btn>
        <Btn type="button" onClick={exportarCsv} disabled={!filtrados.length}>Exportar CSV</Btn>
      </PageHeader>
      <Segmented id="mov-pestana" value={pestana} onChange={setPestana} options={[{ value: 'movimientos' as const, label: 'Movimientos' }, { value: 'pendientes' as const, label: 'Pendientes' }]} />

      <div className="widget p-4 space-y-3">
        <div className="flex flex-wrap gap-2 items-end">
          <label className="text-[12.5px]">Desde<input type="date" className="input-form" value={f.desde ?? ''} onChange={(e) => set({ desde: e.target.value || undefined })} /></label>
          <label className="text-[12.5px]">Hasta<input type="date" className="input-form" value={f.hasta ?? ''} onChange={(e) => set({ hasta: e.target.value || undefined })} /></label>
          <div className="flex gap-1 flex-wrap">{([['mes', 'Este mes'], ['trimestre', 'Este trimestre'], ['anio', 'Este año'], ['todo', 'Todo']] as const).map(([k, l]) => <Btn key={k} type="button" variant="ghost" onClick={() => atajo(k)}>{l}</Btn>)}</div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <label className="text-[12.5px]">Tipo<select className="input-form" value={f.tipo ?? ''} onChange={(e) => set({ tipo: e.target.value as TipoMov | '' })}><option value="">Todos</option><option>Entrada</option><option>Salida</option></select></label>
          <label className="text-[12.5px]">Cuenta<select className="input-form" value={f.cuentaId ?? ''} onChange={(e) => set({ cuentaId: e.target.value || undefined })}><option value="">Todas</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}<option value="sin">Sin cuenta</option></select></label>
          <label className="text-[12.5px]">Categoría<select className="input-form" value={f.categoria ?? ''} onChange={(e) => set({ categoria: e.target.value || undefined })}><option value="">Todas</option>{categorias.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="text-[12.5px]">Sublínea<select className="input-form" value={f.sublinea ?? ''} onChange={(e) => set({ sublinea: e.target.value as SublineaId | '' })}><option value="">Todas</option>{SUBLINEAS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <label className="text-[12.5px]">Socio<select className="input-form" value={f.socioId ?? ''} onChange={(e) => set({ socioId: e.target.value || undefined })}><option value="">Todos</option>{datos.socios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
          <label className="text-[12.5px]">Buscar<input className="input-form" value={f.texto ?? ''} placeholder="Concepto, cliente…" onChange={(e) => set({ texto: e.target.value })} /></label>
        </div>
      </div>

      <div className="widget p-4 flex flex-wrap gap-x-8 gap-y-2 text-[14px]" aria-label="Totales del periodo filtrado">
        <span>{pestana === 'movimientos' ? 'Entradas' : 'Por cobrar'} <b className="num text-[#1f7a4d]">{eur(tot.entradas)} €</b></span>
        <span>{pestana === 'movimientos' ? 'Salidas' : 'Por pagar'} <b className="num text-[#c0392b]">{eur(tot.salidas)} €</b></span>
        <span>Diferencia <b className="num">{eur(tot.diferencia)} €</b></span>
        <span className="text-ink-3">{filtrados.length} filas</span>
      </div>
      {pestana === 'movimientos' && !inicioCaja && <p className="text-[12.5px] text-ink-3">El saldo acumulado empieza en 0 porque todavía no hay ningún saldo apuntado en Caja.</p>}

      <div className="widget p-0 overflow-x-auto" style={{ maxHeight: '70vh' }}>
        <table className="w-max min-w-full text-[13px] border-collapse">
          <thead className="sticky top-0 z-[2] bg-[var(--widget)]">
            <tr>{orden.map((c, i) => (
              <th key={c.k} className={`px-2.5 py-2 font-medium text-ink-3 whitespace-nowrap bg-[var(--widget)] border-b border-black/10 ${c.r ? 'text-right' : 'text-left'}`} style={fijaEn(c, i)}>
                {c.k === 'fecha' ? <button type="button" className="underline-offset-2 hover:underline" onClick={() => setAsc(!asc)} aria-label={`Ordenar por fecha ${asc ? 'de más reciente a más antigua' : 'de más antigua a más reciente'}`}>Fecha {asc ? '↑' : '↓'}</button> : c.label}
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {filtrados.length === 0 && <tr><td colSpan={orden.length} className="px-3 py-6 text-center text-ink-3">No hay movimientos con estos filtros.</td></tr>}
            {filtrados.map((x) => (
              <tr key={x.id} className="cursor-pointer hover:bg-black/[.03] border-b border-black/5" onClick={() => navigate(rutaDe(x))} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') navigate(rutaDe(x)); }} aria-label={`${x.tipo}: ${x.concepto}, ${eur(x.total)} €`}>
                {orden.map((c, i) => (
                  <td key={c.k} className={`px-2.5 py-2 whitespace-nowrap ${c.r ? 'text-right num' : ''} ${c.k === 'concepto' || c.k === 'evento' ? 'max-w-[260px] truncate' : ''} ${estrecha && c.fija ? 'bg-[var(--widget)]' : ''}`} style={fijaEn(c, i)} title={c.k === 'concepto' ? x.concepto : undefined}>{c.cel(x)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] text-ink-3">Pulsa una fila para abrir el evento o el gasto de origen. Los gastos cuentan cuando están pagados, en su fecha de pago; los cobros, en su fecha de cobro.</p>
    </div>
  );
}
