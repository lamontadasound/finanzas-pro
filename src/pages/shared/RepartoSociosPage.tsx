import { LimitedList } from '../../components/kit/LimitedList';
import { PageHeader, YearStepper, Segmented, Pill } from '../../components/kit';
import { RepartoTrimestre } from '../../components/reparto/RepartoTrimestre';
import { sinCapital } from '../../lib/aportaciones';
import { useMemo, useState } from 'react';
import { Plus, Edit2, Trash2, X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { resolveLinea } from '../../config/resolveLinea';
import { uid } from '../../utils/helpers';
import { useDatosReparto } from '../../hooks/useDatosReparto';
import { SUBLINEAS, labelSublinea, type SublineaId } from '../../lib/sublineas';
import { ANIO_SIN_REPARTO, asignacionesDe, calcularAnio, trimestreDe, type AsignacionReparto, type ClaveRetirado } from '../../lib/repartoTrimestre';
import type { MovimientoSocio, MovimientoSocioTipo } from '../../types';

const euro = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const fechaCorta = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const labels: Record<MovimientoSocioTipo, string> = { aportacion_personal: 'Aportación de capital', reintegro_aportacion: 'Retirada de capital', beneficio_reinvertido: 'Beneficio reinvertido', reparto_beneficio_cobrado: 'Reparto de beneficio', adelanto_socio: 'Adelanto del socio', devolucion_adelanto: 'Devolución de adelanto', ajuste: 'Ajuste histórico' };
const COLUMNAS: { id: ClaveRetirado; label: string }[] = [...SUBLINEAS.map((s) => ({ id: s.id as ClaveRetirado, label: s.label })), { id: 'sin', label: 'Sin sublínea' }];
const esAportacion = (t: MovimientoSocioTipo) => t === 'aportacion_personal' || t === 'adelanto_socio';
const esRetirada = (t: MovimientoSocioTipo) => t === 'reintegro_aportacion' || t === 'devolucion_adelanto';
type Fila = { anio: number; trimestre: 1 | 2 | 3 | 4; sublinea: SublineaId | null; importe: number };
type Form = { m: MovimientoSocio; filas: Fila[] };

export function RepartoSociosPage({ linea = 'montada_sound' }: { linea?: 'montada_sound' | 'montada_installations' }) { return <RepartoBody key={linea} linea={linea} />; }

function RepartoBody({ linea }: { linea: 'montada_sound' | 'montada_installations' }) {
  const store = useStore(); const auth = useAuthStore(); const confirm = useConfirmStore((s) => s.show);
  const datos = useDatosReparto();
  const sound = linea === 'montada_sound'; const today = new Date(); const hoy = today.toISOString().slice(0, 10);
  const [year, setYear] = useState(today.getFullYear());
  const [vista, setVista] = useState<'anual' | 'trimestre'>('anual');
  const [showHistory, setShowHistory] = useState(false);
  const [editDeuda, setEditDeuda] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null); const [editing, setEditing] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const start = `${year}-01-01`, end = `${year}-12-31`;
  const inPeriod = (date: string) => date >= start && date <= end;
  const socios = useMemo(() => store.socios.filter((s) => (s.lineaNegocio ?? 'montada_sound') === linea), [store.socios, linea]);
  const ids = new Set(socios.map((s) => s.id));
  const movements = store.movimientosSocios.filter((m) => ids.has(m.socioId));
  const active = socios.filter((s) => s.activo !== false);
  const nombre = (id: string) => socios.find((s) => s.id === id)?.nombre ?? '¿?';

  // Mismo cálculo que la vista del trimestre: la suma de los cuatro trimestres.
  const anual = useMemo(() => calcularAnio({
    year, socios, porcentajes: datos.porcentajes, colchon: datos.colchon, saldoCaja: datos.saldoCaja, asignaciones: datos.asignaciones, deuda: sound ? datos.deuda : undefined,
    ingresos: sinCapital(store.ingresos.filter((i) => resolveLinea(i) === linea), store.movimientosSocios),
    generales: store.gastos.filter((g) => resolveLinea(g) === linea), gastosEvento: store.gastosEvento, movimientos: movements,
  }), [year, socios, datos.porcentajes, datos.colchon, datos.saldoCaja, datos.asignaciones, datos.deuda, sound, store.ingresos, store.gastos, store.gastosEvento, movements, store.movimientosSocios, linea]);

  // Solo las columnas con algo que mostrar (Audiovisual siempre).
  const cols = COLUMNAS.filter((c) => c.id === 'principal' || Math.abs(anual.totales.retirado[c.id] ?? 0) > 0.004 || (c.id !== 'sin' && Math.abs(anual.totales.toca[c.id as SublineaId] ?? 0) > 0.004));

  const asigDe = (m: MovimientoSocio) => asignacionesDe(m, datos.asignaciones);
  const delAnio = (m: MovimientoSocio) => (m.tipo === 'reparto_beneficio_cobrado' ? asigDe(m).some((a) => a.anio === year) || inPeriod(m.fecha) : inPeriod(m.fecha));
  const years = [...new Set([today.getFullYear(), year, ...movements.map((m) => Number(m.fecha.slice(0, 4))), ...store.ingresos.map((i) => Number(i.fechaEvento.slice(0, 4)))])].sort((a, b) => b - a);
  const allowedTypes: MovimientoSocioTipo[] = sound ? ['reparto_beneficio_cobrado', 'aportacion_personal', 'reintegro_aportacion'] : ['reparto_beneficio_cobrado'];

  // Capital: saldo antes del año (sale como «saldo inicial» con su fecha) + movimientos del año.
  const capitalDe = (socioId: string) => {
    const ms = movements.filter((m) => m.socioId === socioId && (esAportacion(m.tipo) || esRetirada(m.tipo)));
    const signo = (m: MovimientoSocio) => (esAportacion(m.tipo) ? m.cantidad : -m.cantidad);
    const hecho = (m: MovimientoSocio) => m.estadoAportacion !== 'pendiente';
    const antes = ms.filter((m) => m.fecha < start && hecho(m)), enAnio = ms.filter((m) => inPeriod(m.fecha) && hecho(m));
    const comprometido = ms.filter((m) => m.fecha <= end && m.estadoAportacion === 'pendiente').reduce((n, m) => n + signo(m), 0);
    const inicial = r2(antes.reduce((n, m) => n + signo(m), 0));
    const hechos = ms.filter(hecho);
    const aportadoTotal = r2(hechos.filter((m) => esAportacion(m.tipo)).reduce((n, m) => n + m.cantidad, 0));
    const retiradoTotal = r2(hechos.filter((m) => esRetirada(m.tipo)).reduce((n, m) => n + m.cantidad, 0));
    const pendienteTotal = r2(ms.filter((m) => m.estadoAportacion === 'pendiente').reduce((n, m) => n + signo(m), 0));
    return { aportadoTotal, retiradoTotal, pendienteTotal, antes, inicial, aportado: r2(enAnio.filter((m) => esAportacion(m.tipo)).reduce((n, m) => n + m.cantidad, 0)), retirado: r2(enAnio.filter((m) => esRetirada(m.tipo)).reduce((n, m) => n + m.cantidad, 0)), comprometido: r2(comprometido), primera: antes.map((m) => m.fecha).sort()[0] };
  };
  type Linea = { tipo: 'mov'; m: MovimientoSocio } | { tipo: 'inicial'; socioId: string; importe: number; n: number; primera?: string };
  const historico: Linea[] = [
    ...movements.filter((m) => showHistory || delAnio(m)).map((m): Linea => ({ tipo: 'mov', m })),
    ...(showHistory || !sound ? [] : active.flatMap((s): Linea[] => { const c = capitalDe(s.id); return c.inicial !== 0 ? [{ tipo: 'inicial', socioId: s.id, importe: c.inicial, n: c.antes.length, primera: c.primera }] : []; })),
  ].sort((a, b) => (b.tipo === 'mov' ? b.m.fecha : start).localeCompare(a.tipo === 'mov' ? a.m.fecha : start));

  const filaPorDefecto = (fecha: string, importe: number): Fila => { const t = trimestreDe(fecha); return { anio: t.year, trimestre: t.q, sublinea: 'principal', importe }; };
  const newMovement = (socioId: string, tipo: MovimientoSocioTipo = 'reparto_beneficio_cobrado') => {
    setError(''); setEditing(false);
    const fecha = inPeriod(hoy) ? hoy : end;
    setForm({ m: { id: uid(), socioId, tipo, fecha, cantidad: 0, concepto: tipo === 'reparto_beneficio_cobrado' ? `Reparto ${year}` : '', createdAt: new Date().toISOString(), ...(esAportacion(tipo) && { formaAportacion: 'dinero' as const, estadoAportacion: 'pagado' as const }) }, filas: [{ ...filaPorDefecto(fecha, 0), sublinea: 'principal' }] });
  };
  const editar = (m: MovimientoSocio) => { setEditing(true); setError(''); setForm({ m: { ...m }, filas: m.tipo === 'reparto_beneficio_cobrado' ? asigDe(m).map(({ anio, trimestre, sublinea, importe }) => ({ anio, trimestre, sublinea, importe })) : [] }); };
  const setM = (p: Partial<MovimientoSocio>) => form && setForm({ ...form, m: { ...form.m, ...p } });
  const setFila = (k: number, p: Partial<Fila>) => form && setForm({ ...form, filas: form.filas.map((f, i) => (i === k ? { ...f, ...p } : f)) });

  const save = async () => {
    if (!form || busy) return;
    const m = { ...form.m, cantidad: r2(form.m.cantidad) };
    if (!ids.has(m.socioId) || !m.fecha || !Number.isFinite(m.cantidad) || m.cantidad <= 0 || !m.concepto.trim()) { setError('Selecciona socio, fecha, concepto e importe mayor que cero.'); return; }
    const reparto = m.tipo === 'reparto_beneficio_cobrado';
    if (reparto && sound) {
      const filas = form.filas.length ? form.filas : [filaPorDefecto(m.fecha, m.cantidad)];
      if (filas.some((f) => !(f.importe > 0))) { setError('Cada trimestre necesita un importe mayor que cero (o quita la fila).'); return; }
      const suma = r2(filas.reduce((n, f) => n + f.importe, 0));
      if (suma !== m.cantidad) { setError(`Los trimestres suman ${euro(suma)} y el reparto es de ${euro(m.cantidad)}: tienen que coincidir.`); return; }
      if (!editing && filas.some((f) => !f.sublinea)) { setError('Elige la sublínea de cada parte del reparto.'); return; }
      const claves = filas.map((f) => `${f.anio}-${f.trimestre}-${f.sublinea}`);
      if (new Set(claves).size !== claves.length) { setError('Hay dos filas con el mismo trimestre y sublínea: júntalas en una.'); return; }
    }
    if (!(editing ? auth.canEditLinea(linea) : auth.canCreateLinea(linea))) { setError('No tienes permiso para guardar.'); return; }
    setBusy(true); setError('');
    try {
      const ok = editing ? await store.updateMovimientoSocio(m.id, m) : await store.addMovimientoSocio(m);
      if (!ok) { setError('No se pudo guardar. Revisa el aviso y vuelve a intentarlo.'); return; }
      if (sound) {
        const filas: AsignacionReparto[] = reparto ? (form.filas.length ? form.filas : [filaPorDefecto(m.fecha, m.cantidad)]).map((f) => ({ ...f, movimientoId: m.id, importe: r2(f.importe) })) : [];
        if (reparto || editing) await datos.guardarAsignaciones(m.id, filas);
      }
      setForm(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el movimiento.'); } finally { setBusy(false); }
  };

  const guardarDeuda = async () => {
    const v = Number((editDeuda ?? '').replace(',', '.'));
    if (editDeuda?.trim() === '' || !Number.isFinite(v) || v < 0) { setError('Escribe un importe de 0 € o más.'); return; }
    setBusy(true); setError('');
    try { await datos.guardarDeuda(r2(v)); setEditDeuda(null); } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar la deuda.'); } finally { setBusy(false); }
  };

  const selector = sound && <Segmented id="reparto-vista" value={vista} onChange={setVista} options={[{ value: 'anual' as const, label: 'Movimientos del año' }, { value: 'trimestre' as const, label: 'Reparto del trimestre' }]} />;
  if (sound && vista === 'trimestre') return <div className="space-y-6"><PageHeader title="Reparto" />{selector}{datos.cargando ? <p className="text-ink-3 text-[14px]">Cargando…</p> : <RepartoTrimestre datos={datos} />}</div>;

  const t = anual.totales;
  const celda = (toca: number | null, ret: number) => (
    <td className="num text-right px-2 py-2 align-top">
      {toca !== null && <span className="block">{euro(toca)}</span>}
      <small className="block text-ink-3">ret. {euro(ret)}</small>
      {!anual.sinReparto && <small className={`block font-medium ${(toca ?? 0) - ret < 0 ? 'text-[#c0392b]' : ''}`}>pend. {euro(r2((toca ?? 0) - ret))}</small>}
    </td>
  );

  return <div className="space-y-6">
    <PageHeader title="Reparto"><YearStepper year={year} years={years} onChange={setYear} /></PageHeader>
    {selector}
    {(datos.error) && <div role="alert" className="banner banner-danger">{datos.error}</div>}
    <section className="widget hero-card p-6">
      <p className="text-sm opacity-75">Beneficio {year} (sin IVA)</p>
      <p className="text-4xl font-semibold mt-2">{euro(anual.beneficio)}</p>
      <p className="text-sm opacity-75 mt-2">{anual.trimestres.map((q) => `T${q.q} ${euro(q.beneficio)}`).join(' · ')}</p>
      <div className="flex flex-wrap gap-6 mt-5 text-sm">
        {anual.aDeuda !== 0 && <span>Para la deuda: <b>{euro(anual.aDeuda)}</b></span>}
        <span>Le toca a los socios: <b>{euro(t.tocaTotal)}</b></span>
        <span>Retirado: <b>{euro(t.retiradoTotal)}</b></span>
        <span>Pendiente de repartir: <b>{euro(t.pendiente)}</b></span>
      </div>
    </section>
    {sound && year >= ANIO_SIN_REPARTO && <section className="widget p-5" aria-label="Deuda de la empresa">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold">Deuda de la empresa</h2>
          <p className="text-2xl font-semibold mt-1">{anual.deudaRestante === null ? 'Sin indicar' : euro(anual.deudaRestante)}</p>
          <p className="text-sm text-gray-500 mt-1">{anual.sinReparto ? `En ${year} no hay reparto: el beneficio paga la inversión. Desde 2027 se reparte entre los cuatro socios, cuando la deuda llegue a cero.` : anual.deudaRestante === null ? 'Hasta que se indique la deuda no se reparte nada.' : anual.deudaRestante > 0 ? 'El beneficio va a la deuda hasta que llegue a cero.' : 'Deuda pagada: lo que sobra se reparte entre los socios.'}</p></div>
        {auth.canEditLinea(linea) && editDeuda === null && <Button size="sm" variant="secondary" onClick={() => { setError(''); setEditDeuda(datos.deuda === null ? '' : String(datos.deuda)); }}>{datos.deuda === null ? 'Indicar deuda' : 'Cambiar'}</Button>}
      </div>
      {editDeuda !== null && <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void guardarDeuda(); }}>
        <label className="text-sm">Deuda que queda al cerrar 2026 (€)<input autoFocus inputMode="decimal" className="input-form mt-1" value={editDeuda} onChange={(e) => setEditDeuda(e.target.value)} /></label>
        <Button type="submit" disabled={busy}>Guardar</Button><Button type="button" variant="secondary" disabled={busy} onClick={() => setEditDeuda(null)}>Cancelar</Button>
        {error && <p role="alert" className="w-full text-sm text-red-600">{error}</p>}
      </form>}
    </section>}
    <p className="text-sm text-gray-500">Beneficio = ingresos sin IVA de los eventos del año − sus gastos (en la fecha del evento) − gastos generales del año. Es el mismo criterio que en Resultados, Panel y la vista del trimestre. «Pendiente» es lo que le toca a cada socio menos lo que ha retirado, contando también lo retirado de más.</p>

    {sound && <section className="widget p-5">
      <h2 className="font-semibold mb-3">Por socio y sublínea · {year}</h2>
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-[13.5px] min-w-[760px]">
          <thead><tr className="text-ink-3 text-left"><th className="font-normal py-1.5 px-2">Socio</th>{cols.map((c) => <th key={c.id} className="font-normal text-right px-2">{c.label}</th>)}<th className="font-normal text-right px-2">Total</th></tr></thead>
          <tbody>
            {anual.filas.map((f) => (
              <tr key={f.socio.id} className="border-t border-black/5">
                <td className="py-2 px-2 font-medium align-top">{f.socio.nombre}
                  {!anual.sinReparto && <small className="block font-normal text-ink-3">acumulado {f.porTrimestre.map((q) => `T${q.q} ${euro(q.acumulado)}`).join(' · ')}</small>}
                </td>
                {cols.map((c) => celda(c.id === 'sin' ? null : f.toca[c.id as SublineaId], f.retirado[c.id]))}
                <td className="num text-right px-2 py-2 align-top font-semibold"><span className="block">{euro(f.tocaTotal)}</span><small className="block text-ink-3 font-normal">ret. {euro(f.retiradoTotal)}</small><small className={`block ${f.pendiente < 0 ? 'text-[#c0392b]' : ''}`}>{f.pendiente < 0 ? `retirado de más ${euro(-f.pendiente)}` : `pend. ${euro(f.pendiente)}`}</small></td>
              </tr>
            ))}
            <tr className="border-t-2 border-black/10 font-semibold">
              <td className="py-2 px-2">Total</td>
              {cols.map((c) => celda(c.id === 'sin' ? null : t.toca[c.id as SublineaId], t.retirado[c.id]))}
              <td className="num text-right px-2 py-2"><span className="block">{euro(t.tocaTotal)}</span><small className="block text-ink-3 font-normal">ret. {euro(t.retiradoTotal)}</small><small className="block">pend. {euro(t.pendiente)}</small></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500 mt-3">Le toca = suma de los cuatro trimestres. Por ahora todo el beneficio (también Casino e Instalaciones) se reparte con los porcentajes de Audiovisual; las demás columnas aparecen cuando tengan importes. El acumulado arrastra de un trimestre a otro lo pendiente o lo retirado de más.</p>
    </section>}

    {sound && active.length > 0 && (() => { const cs = active.map((s) => capitalDe(s.id)); const ap = r2(cs.reduce((n, c) => n + c.aportadoTotal - c.retiradoTotal, 0)), pend = r2(cs.reduce((n, c) => n + c.pendienteTotal, 0));
      return <p className="text-sm text-gray-600">Capital aportado por los socios: <b className="text-gray-900">{euro(ap)}</b>{pend !== 0 && <> · comprometido pendiente <b className="text-amber-700">{euro(pend)}</b></>}</p>; })()}
    <div className="grid md:grid-cols-3 gap-4">{active.map((s) => {
      const f = anual.filas.find((x) => x.socio.id === s.id); const c = capitalDe(s.id);
      return <section key={s.id} className="widget p-5 space-y-4"><h2 className="font-semibold text-lg">{s.nombre}</h2>
        <div><p className="text-xs text-gray-500">Retirado en repartos de {year}</p><p className="text-3xl font-semibold mt-1">{euro(f?.retiradoTotal ?? 0)}</p>{f && !anual.sinReparto && <p className={`text-sm mt-1 ${f.pendiente < 0 ? 'text-[#c0392b]' : 'text-gray-500'}`}>{f.pendiente < 0 ? `Retirado de más: ${euro(-f.pendiente)}` : `Pendiente: ${euro(f.pendiente)}`}</p>}</div>
        {sound && <dl className="text-sm space-y-2 border-t pt-4">
          <div className="flex justify-between"><dt>Aportación total</dt><dd>{euro(c.aportadoTotal)}</dd></div>
          {c.retiradoTotal !== 0 && <div className="flex justify-between"><dt>Capital retirado</dt><dd>{euro(c.retiradoTotal)}</dd></div>}
          <div className="flex justify-between font-medium"><dt>Capital</dt><dd>{euro(r2(c.aportadoTotal - c.retiradoTotal))}</dd></div>
          {c.pendienteTotal !== 0 && <div className="flex justify-between text-amber-700"><dt>Comprometido pendiente</dt><dd>{euro(c.pendienteTotal)}</dd></div>}
          {c.aportado !== 0 && <p className="text-xs text-gray-500">De la aportación total, {euro(c.aportado)} en {year}.</p>}
        </dl>}
        {auth.canCreateLinea(linea) && <div className="flex flex-wrap gap-2">{!anual.sinReparto && <Button size="sm" onClick={() => newMovement(s.id)} icon={<Plus size={14} />}>Registrar reparto</Button>}{sound && <><Button size="sm" variant="secondary" onClick={() => newMovement(s.id, 'aportacion_personal')}>Aportar capital</Button><Button size="sm" variant="secondary" onClick={() => newMovement(s.id, 'reintegro_aportacion')}>Retirar capital</Button></>}</div>}
      </section>;
    })}</div>
    {active.length === 0 && <p className="rounded-2xl bg-white p-5">No hay socios activos configurados para esta línea.</p>}

    <section className="widget p-5">
      <div className="flex justify-between flex-wrap gap-3 mb-4"><h2 className="font-semibold">Histórico</h2><label className="text-sm flex gap-2"><input type="checkbox" checked={showHistory} onChange={(e) => setShowHistory(e.target.checked)} />Todo el historial</label></div>
      <div className="divide-y">{historico.length === 0 && <p className="py-6 text-sm text-gray-500">Todavía no hay movimientos en este periodo.</p>}
        <LimitedList>{historico.map((h) => h.tipo === 'inicial' ? (
          <div key={`ini-${h.socioId}`} className="list-row flex-wrap"><div><p className="font-medium">{nombre(h.socioId)} · Saldo inicial de capital</p><p className="text-sm text-gray-500">{fechaCorta(start)} · capital acumulado antes de {year}</p><p className="text-sm text-gray-500">{h.n} {h.n === 1 ? 'movimiento' : 'movimientos'} desde {h.primera ? fechaCorta(h.primera) : '—'}. Marca «Todo el historial» para verlos.</p></div><span className="font-semibold">{euro(h.importe)}</span></div>
        ) : (() => {
          const m = h.m; const as = m.tipo === 'reparto_beneficio_cobrado' ? asigDe(m) : [];
          return <div key={m.id} className="list-row flex-wrap"><div>
            <p className="font-medium">{nombre(m.socioId)} · {labels[m.tipo] ?? m.tipo}{m.sinEfectoCaja && <span className="ml-2 text-xs font-normal text-gray-500">· sin efecto en caja</span>}{m.formaAportacion === 'trabajo' && <span className="ml-2 text-xs font-normal text-gray-500">· en trabajo</span>}{m.estadoAportacion === 'pendiente' && <span className="ml-2"><Pill tone="warning">pendiente</Pill></span>}{m.facturaId && <span className="ml-2 text-xs font-normal text-gray-500">· factura {store.facturas.find((f) => f.id === m.facturaId)?.numero ?? ''}</span>}{m.ingresoId && <span className="ml-2 text-xs font-normal text-gray-500">· pagada con un ingreso</span>}</p>
            <p className="text-sm text-gray-500">{m.fecha} · {m.concepto}</p>
            {sound && as.length > 0 && <p className="text-sm mt-1 flex flex-wrap gap-1.5">{as.map((a, k) => <span key={k} className={`px-2 py-0.5 rounded-full text-xs ${a.sublinea ? 'bg-black/5' : 'bg-amber-100 text-amber-900'}`}>T{a.trimestre} {a.anio} · {a.sublinea ? labelSublinea(a.sublinea) : 'Sin sublínea'} · {euro(a.importe)}</span>)}</p>}
            {m.observaciones && <p className="text-sm text-gray-500">{m.observaciones}</p>}
          </div><div className="flex gap-3 items-center"><span className="font-semibold">{euro(m.cantidad)}</span>{auth.canEditLinea(linea) && <button aria-label={`Editar ${m.concepto}`} className="p-2 rounded-xl hover:bg-accent-50" onClick={() => editar(m)}><Edit2 size={16} /></button>}{auth.canDeleteLinea(linea) && <button aria-label={`Eliminar ${m.concepto}`} className="p-2 text-red-600 rounded-xl hover:bg-red-50" onClick={() => confirm('¿Eliminar este movimiento de socio?', () => store.deleteMovimientoSocio(m.id))}><Trash2 size={16} /></button>}</div></div>;
        })())}</LimitedList>
      </div>
    </section>
    <p className="text-xs text-gray-500">Aportaciones, retiradas y repartos no cambian los ingresos ni los gastos operativos. Las aportaciones en trabajo o pendientes no mueven Caja ni Movimientos.</p>

    <Modal isOpen={!!form} onClose={() => { if (!busy) setForm(null); }} title={editing ? 'Editar movimiento' : 'Registrar movimiento'} size="md">{form && <div className="space-y-4">
      <label className="block text-sm">Socio<select className="input-form mt-1" value={form.m.socioId} onChange={(e) => setM({ socioId: e.target.value })}>{socios.map((s) => <option key={s.id} value={s.id}>{s.nombre}{s.activo === false ? ' (archivado)' : ''}</option>)}</select></label>
      <label className="block text-sm">Movimiento<select className="input-form mt-1" value={form.m.tipo} onChange={(e) => { const tipo = e.target.value as MovimientoSocioTipo; setForm({ ...form, m: { ...form.m, tipo, ...(esAportacion(tipo) ? { formaAportacion: form.m.formaAportacion ?? 'dinero', estadoAportacion: form.m.estadoAportacion ?? 'pagado' } : { formaAportacion: undefined, estadoAportacion: undefined }) }, filas: tipo === 'reparto_beneficio_cobrado' && !form.filas.length ? [{ ...filaPorDefecto(form.m.fecha, form.m.cantidad), sublinea: 'principal' }] : form.filas }); }}>{[...new Set([...allowedTypes, ...(editing ? [form.m.tipo] : [])])].map((t) => <option key={t} value={t}>{labels[t]}</option>)}</select></label>
      <label className="block text-sm">Fecha del movimiento<input type="date" className="input-form mt-1" value={form.m.fecha} onChange={(e) => setM({ fecha: e.target.value })} /></label>
      <label className="block text-sm">Importe (€)<input type="number" min="0.01" step="0.01" className="input-form mt-1" value={form.m.cantidad} onChange={(e) => { const v = Number(e.target.value); setForm({ ...form, m: { ...form.m, cantidad: v }, filas: form.filas.length === 1 ? [{ ...form.filas[0], importe: v }] : form.filas }); }} /></label>
      <label className="block text-sm">Concepto<input className="input-form mt-1" value={form.m.concepto} onChange={(e) => setM({ concepto: e.target.value })} /></label>

      {sound && form.m.tipo === 'reparto_beneficio_cobrado' && <fieldset className="rounded-xl border border-black/10 p-3 space-y-2">
        <legend className="text-sm font-medium px-1">Trimestre y sublínea</legend>
        {form.filas.map((f, k) => <div key={k} className="grid grid-cols-[1fr_1fr_1.4fr_1fr_auto] gap-2 items-end">
          <label className="text-xs">Año<input type="number" className="input-form mt-1" value={f.anio} onChange={(e) => setFila(k, { anio: Number(e.target.value) })} /></label>
          <label className="text-xs">Trimestre<select className="input-form mt-1" value={f.trimestre} onChange={(e) => setFila(k, { trimestre: Number(e.target.value) as 1 | 2 | 3 | 4 })}>{[1, 2, 3, 4].map((q) => <option key={q} value={q}>T{q}</option>)}</select></label>
          <label className="text-xs">Sublínea<select className="input-form mt-1" value={f.sublinea ?? ''} onChange={(e) => setFila(k, { sublinea: (e.target.value || null) as SublineaId | null })}><option value="">Sin sublínea</option>{SUBLINEAS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <label className="text-xs">Importe<input type="number" min="0.01" step="0.01" className="input-form mt-1" value={f.importe} onChange={(e) => setFila(k, { importe: Number(e.target.value) })} /></label>
          <button type="button" aria-label="Quitar fila" disabled={form.filas.length === 1} className="p-2 rounded-xl hover:bg-red-50 text-red-600 disabled:opacity-30" onClick={() => setForm({ ...form, filas: form.filas.filter((_, i) => i !== k) })}><X size={16} /></button>
        </div>)}
        <div className="flex flex-wrap justify-between items-center gap-2 text-sm">
          <button type="button" className="text-accent-700 underline" onClick={() => { const ult = form.filas[form.filas.length - 1]; const resto = r2(form.m.cantidad - form.filas.reduce((n, x) => n + (x.importe || 0), 0)); setForm({ ...form, filas: [...form.filas, { anio: ult?.anio ?? year, trimestre: ult?.trimestre ?? 1, sublinea: ult?.sublinea ?? 'principal', importe: Math.max(0, resto) }] }); }}>+ Dividir en otro trimestre o sublínea</button>
          <span className={r2(form.filas.reduce((n, x) => n + (x.importe || 0), 0)) === r2(form.m.cantidad) ? 'text-gray-500' : 'text-red-600'}>Suma {euro(r2(form.filas.reduce((n, x) => n + (x.importe || 0), 0)))} de {euro(r2(form.m.cantidad || 0))}</span>
        </div>
        <small className="block text-gray-500">Un reparto que cubre varios trimestres (p. ej. «hasta septiembre») se divide aquí entre T1, T2 y T3.</small>
      </fieldset>}

      {sound && esAportacion(form.m.tipo) && <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm">Forma<select className="input-form mt-1" value={form.m.formaAportacion ?? 'dinero'} onChange={(e) => setM({ formaAportacion: e.target.value as 'dinero' | 'trabajo' })}><option value="dinero">Dinero</option><option value="trabajo">Trabajo</option></select></label>
        <label className="block text-sm">Estado<select className="input-form mt-1" value={form.m.estadoAportacion ?? 'pagado'} onChange={(e) => setM({ estadoAportacion: e.target.value as 'pendiente' | 'pagado' })}><option value="pagado">Pagado</option><option value="pendiente">Pendiente</option></select></label>
        <small className="col-span-2 text-gray-500">En trabajo o pendiente: cuenta en el capital comprometido del socio, pero no mueve Caja ni Movimientos.</small>
      </div>}
      <label className="block text-sm">Notas<textarea className="input-form mt-1" value={form.m.observaciones ?? ''} onChange={(e) => setM({ observaciones: e.target.value })} /></label>
      {sound && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={!!form.m.sinEfectoCaja} onChange={(e) => setM({ sinEfectoCaja: e.target.checked })} /><span>Sin efecto en caja<small className="block text-gray-500">No entra ni sale dinero (por ejemplo, una deuda compensada). Cuenta en el capital del socio, pero no en Caja ni en Movimientos.</small></span></label>}
      {sound && esAportacion(form.m.tipo) && <>
        <label className="block text-sm">Pagada con la factura<select className="input-form mt-1" value={form.m.facturaId ?? ''} onChange={(e) => setM({ facturaId: e.target.value || undefined })}><option value="">Ninguna</option>{store.facturas.filter((f) => f.tipo === 'emitida' && f.estado !== 'borrador' && f.estado !== 'anulada' && resolveLinea(f) === linea).sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? '')).map((f) => <option key={f.id} value={f.id}>{f.numero} · {f.cliente} · {euro(f.total)}</option>)}</select><small className="block text-gray-500 mt-1">Es capital del socio, no una venta: no cuenta como ingreso; su IVA sí cuenta en el IVA.</small></label>
        <label className="block text-sm">Pagada con el ingreso o evento<select className="input-form mt-1" value={form.m.ingresoId ?? ''} onChange={(e) => setM({ ingresoId: e.target.value || undefined })}><option value="">Ninguno</option>{store.ingresos.filter((i) => resolveLinea(i) === linea).sort((a, b) => b.fechaEvento.localeCompare(a.fechaEvento)).map((i) => <option key={i.id} value={i.id}>{i.fechaEvento} · {i.concepto} · {euro(i.total)}</option>)}</select><small className="block text-gray-500 mt-1">Ese ingreso deja de contar como ingreso del negocio (en Resumen, Resultados y Reparto) para no contarlo dos veces.</small></label>
      </>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button disabled={busy} onClick={save}>{busy ? 'Guardando…' : 'Guardar movimiento'}</Button>
    </div>}</Modal>
  </div>;
}

