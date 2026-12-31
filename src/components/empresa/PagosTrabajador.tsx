import { useState } from 'react';
import { Btn, Chips, Field, Pill } from '../kit';
import { LimitedList } from '../kit/LimitedList';
import { useStore } from '../../store/useStore';
import { fmt } from '../../utils/helpers';
import { elegirDia, hoyISO } from '../../lib/pagoGasto';
import { cuentasDe, datosDeTrabajador, pagosDeTrabajador, pagosSinEnlazar, resumenPagos, type PagoTrabajador, type TrabajadorGasto } from '../../lib/trabajadores';
import type { Gasto, GastoEvento, PaymentMethod } from '../../types';

const dia = (f: string) => new Date(`${f.slice(0, 10)}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

/** Todo lo que se le ha pagado a un trabajador, y apuntar un pago nuevo. */
export function PagosTrabajador({ t }: { t: TrabajadorGasto }) {
  const { gastos, gastosEvento, ingresos, addGasto, addGastoEvento, updateGasto, updateGastoEvento } = useStore();
  const d = { gastos, gastosEvento, ingresos }, pagos = pagosDeTrabajador(t.id, d), sueltos = pagosSinEnlazar(t.nombre, d), r = resumenPagos(pagos);
  const alta = t.relacion === 'laboral' || t.relacion === 'socio';
  const vacio = { base: '', papel: '', fecha: hoyISO(), concepto: '', evento: '', metodo: 'transferencia' as PaymentMethod };
  const [f, setF] = useState<typeof vacio | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const eventos = ingresos.filter((i) => i.area === 'montada' && i.estadoPago !== 'cancelado').sort((a, b) => b.fechaEvento.localeCompare(a.fechaEvento)).slice(0, 80);
  const c = cuentasDe(t, Number(f?.base) || 0);

  const guardar = async () => {
    if (!f) return;
    const partes = (alta ? [['transferencia', Number(f.base) || 0], ['efectivo', Number(f.papel) || 0]] : [[f.metodo, Number(f.base) || 0]]) as [PaymentMethod, number][];
    const validas = partes.filter(([, n]) => n > 0);
    if (!validas.length) { setError('Escribe cuánto se le paga.'); return; }
    if (!f.fecha) { setError('Pon el día del pago.'); return; }
    setBusy(true); setError('');
    for (const [metodoPago, base] of validas) {
      const x = datosDeTrabajador(t, base), concepto = f.concepto.trim() || t.nombre;
      const comun = { ...x, id: crypto.randomUUID(), area: 'montada' as const, fecha: f.fecha, ...elegirDia(f.fecha), concepto, categoria: 'Personal', metodoPago, pagadoPor: 'La Montada' as const, facturaRecibida: false, tipo: 'variable' as const, createdAt: new Date().toISOString() };
      const ok = f.evento
        ? await addGastoEvento({ ...comun, ingresoId: f.evento, importe: x.total, totalConIva: x.total } as GastoEvento)
        : await addGasto({ ...comun, deducible: metodoPago !== 'efectivo', lineaNegocio: 'montada_sound' } as Gasto);
      if (!ok) { setBusy(false); setError(`No se ha podido guardar el pago${validas.length > 1 ? ` en ${metodoPago === 'efectivo' ? 'papel' : 'transferencia'}. Mira en la lista cuál falta` : ''}.`); return; }
      // Lo ya guardado no se repite si falla el segundo.
      setF((y) => y && (metodoPago === 'efectivo' ? { ...y, papel: '' } : { ...y, base: '' }));
    }
    setBusy(false); setF(null);
  };
  const enlazar = async (ps: PagoTrabajador[]) => {
    setBusy(true); setError('');
    for (const p of ps) if (!await (p.origen === 'general' ? updateGasto(p.id, { trabajadorId: t.id }) : updateGastoEvento(p.id, { trabajadorId: t.id }))) { setError('No se han podido pasar todos. Vuelve a intentarlo.'); break; }
    setBusy(false);
  };
  const fila = (p: PagoTrabajador, extra?: React.ReactNode) => <div key={p.id} className="list-row">
    <div className="list-main min-w-0"><b className="font-medium break-words">{p.evento ?? p.concepto}</b><small>{dia(p.fecha)}{p.evento ? ` · ${p.concepto}` : ''}</small></div>
    <Pill tone={!p.pagado ? 'warning' : p.papel ? 'neutral' : 'info'}>{!p.pagado ? 'Pendiente' : p.papel ? 'Papel' : 'Transferencia'}</Pill><b className="num whitespace-nowrap">{fmt(p.importe)}</b>{extra}
  </div>;

  return <div className="space-y-4">
    <dl className="flex gap-2 text-[12.5px]">
      {([['En transferencia', r.transfer], ['En papel', r.papel], ['Pendiente', r.pendiente]] as const).map(([k, n]) => <div key={k} className="flex-1 min-w-0 rounded-xl bg-black/[.04] px-2.5 py-2"><dt className="text-ink-3">{k}</dt><dd className="num font-semibold text-[14.5px] sm:text-[16px]">{fmt(n)}</dd></div>)}
    </dl>
    {error && <div role="alert" className="banner banner-danger">{error}</div>}
    {!f ? <Btn type="button" variant="primary" onClick={() => setF(vacio)}>Apuntar pago</Btn> : <form className="widget p-4 grid gap-3 grid-cols-2" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
      <Field label={alta ? 'En transferencia (€)' : 'Importe sin IVA (€)'}><input type="number" inputMode="decimal" min="0" step="0.01" className="input-form num" value={f.base} onChange={(e) => setF({ ...f, base: e.target.value })} /></Field>
      {alta ? <Field label="En papel (€)"><input type="number" inputMode="decimal" min="0" step="0.01" className="input-form num" value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })} /></Field>
        : <div className="field"><span className="field-label">Se paga en</span><Chips label="Se paga en" value={f.metodo} onChange={(metodo) => setF({ ...f, metodo })} options={[{ value: 'transferencia', label: 'Transferencia' }, { value: 'efectivo', label: 'Papel' }]} /></div>}
      {!alta && <p className="col-span-2 rounded-xl bg-black/[.04] px-3 py-2 text-[13.5px]"><span className="num">{fmt(c.base)} + {fmt(c.importeIva)}</span> de IVA ({c.iva} %){c.tipoProveedor === 'autonomo' && <><span className="num"> − {fmt(c.irpf)}</span> de IRPF ({c.retencion} %)</>} = <b className="num">se le paga {fmt(c.aPagar)}</b></p>}
      <Field label="Día del pago"><input type="date" className="input-form" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></Field>
      <Field label="Evento"><select className="input-form" value={f.evento} onChange={(e) => setF({ ...f, evento: e.target.value })}><option value="">Ninguno</option>{eventos.map((i) => <option key={i.id} value={i.id}>{dia(i.fechaEvento)} · {i.concepto}</option>)}</select></Field>
      <Field label="Concepto" wide><input className="input-form" placeholder={t.nombre} value={f.concepto} onChange={(e) => setF({ ...f, concepto: e.target.value })} /></Field>
      <div className="col-span-2 flex gap-2"><Btn type="button" disabled={busy} onClick={() => { setF(null); setError(''); }}>Cancelar</Btn><Btn type="submit" variant="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar pago'}</Btn></div>
    </form>}
    {pagos.length > 0 ? <div className="widget"><LimitedList>{pagos.map((p) => fila(p))}</LimitedList></div> : <p className="text-ink-3 text-[14px]">Sin pagos todavía.</p>}
    {sueltos.length > 0 && <section>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2"><p className="text-[14px]"><b>{sueltos.length} {sueltos.length === 1 ? 'gasto nombra' : 'gastos nombran'} a {t.nombre.trim().split(/\s+/)[0]}</b> y no {sueltos.length === 1 ? 'está' : 'están'} en su ficha.</p><Btn type="button" disabled={busy} onClick={() => void enlazar(sueltos)}>Son todos suyos</Btn></div>
      <div className="widget"><LimitedList>{sueltos.map((p) => fila(p, <button type="button" className="underline text-[13px] whitespace-nowrap" disabled={busy} onClick={() => void enlazar([p])}>Es suyo</button>))}</LimitedList></div>
    </section>}
  </div>;
}
