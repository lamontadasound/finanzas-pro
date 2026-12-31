import type { Dispatch, SetStateAction } from 'react';
import type { Ingreso, PaymentStatus } from '../../types';
import { Chips, Field, FormGroup } from '../kit';
import { LineaIva, ReservaFields } from '../forms/ReservaFields';
import { VIAS, viaDe, type Via } from '../../lib/viaCobro';
import { conMetodo, sinIvaEnCobro } from '../../lib/cobros';
import { cobradoDe, desgloseCobro, estadoPagoDesdeCobrado, ivaPorCobros, reservasDe, totalesEvento, totalReservasDe } from '../../lib/contabilidad';
import { fmt } from '../../utils/helpers';

const ESTADOS: { value: PaymentStatus; label: string }[] = [{ value: 'pendiente', label: 'Pendiente' }, { value: 'parcial', label: 'Parte cobrada' }, { value: 'pagado', label: 'Cobrado todo' }];
const IMPORTES: (keyof Ingreso)[] = ['reserva', 'reserva2', 'tieneReserva', 'numeroReservas'];

/** Dinero de un evento de La Montada: precio, reservas y resto, cada cobro en transferencia (con IVA) o en papel (sin IVA). */
export function CobrosEvento({ value: v, setForm, setField }: { value: Partial<Ingreso>; setForm: Dispatch<SetStateAction<Partial<Ingreso>>>; setField: (k: keyof Ingreso, x: unknown) => void }) {
  const cambiar = (patch: Partial<Ingreso>) => setForm((antes) => {
    const x = { ...antes, ...patch };
    if (ivaPorCobros(x) || 'porcentajeIVA' in patch) Object.assign(x, totalesEvento(x));
    // «Cobrado todo» solo se recalcula si cambia un importe; presupuestos y cancelados, nunca.
    const fijo = !['pendiente', 'parcial', 'pagado'].includes(String(antes.estadoPago)) || (antes.estadoPago === 'pagado' && !IMPORTES.some((k) => k in patch));
    return fijo ? x : { ...x, estadoPago: estadoPagoDesdeCobrado(x.total ?? 0, (x.pagosRecibidos ?? 0) + totalReservasDe(x)) };
  });
  const total = v.total ?? 0, cobrado = cobradoDe(v as Ingreso), pendiente = Math.max(0, total - cobrado);
  const restoBase = Math.max(0, (v.baseImponible ?? 0) - reservasDe(v).reduce((a, d) => a + d.base, 0)), conIva = v.restanteIncluyeIva ?? !ivaPorCobros(v);
  const resto = desgloseCobro(v, restoBase, conIva);
  return <>
    <div id="campo-importe"><FormGroup title="Dinero">
      <Field label="Precio sin IVA (€)" wide><input type="number" inputMode="decimal" step="0.01" value={v.baseImponible || ''} onChange={(e) => setField('baseImponible', parseFloat(e.target.value) || 0)} className="input-form num" /></Field>
      <dl className="field-wide flex gap-2 text-[12.5px]" aria-label="Resumen">
        {([['Total', total], ['Cobrado', cobrado], ['Pendiente', pendiente]] as const).map(([k, n]) => <div key={k} className="flex-1 min-w-0 rounded-xl bg-black/[.04] px-2.5 py-2"><dt className="text-ink-3">{k}</dt><dd className="num font-semibold text-[14.5px] sm:text-[16px]">{fmt(n)}</dd></div>)}
      </dl>
      <p className="field-hint field-wide">{(v.importeIVA ?? 0) > 0 ? `El total lleva ${fmt(v.importeIVA ?? 0)} de IVA.` : 'El total no lleva IVA.'}{v.facturaEmitida && v.porcentajeIVA !== 0 ? ' Con factura emitida, todo lleva IVA aunque se cobre en papel.' : ''}</p>
    </FormGroup></div>
    <div id="campo-cobros"><FormGroup title="Cobros">
      <ReservaFields value={v} onChange={cambiar} />
      <section aria-label="Resto" className="field-wide rounded-xl border border-black/10 p-3 space-y-3">
        <b className="text-[14px]">{v.tieneReserva ? 'Resto' : 'Pago'}</b>
        <Chips<Via> label="El resto se paga en" value={viaDe(v.metodoPago)} onChange={(m) => cambiar(conMetodo(v, 'resto', m as 'transferencia' | 'efectivo'))} options={VIAS} />
        <LineaIva d={resto} conIva={conIva} onChange={(x) => cambiar(x ? { restanteIncluyeIva: true } : sinIvaEnCobro(v, 'resto'))} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Estado"><select aria-label="Estado del pago" value={v.estadoPago} onChange={(e) => setField('estadoPago', e.target.value)} className="input-form">
            {!ESTADOS.some((e) => e.value === v.estadoPago) && <option value={v.estadoPago}>{v.estadoPago}</option>}{ESTADOS.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
          </select></Field>
          <Field label="Día"><input aria-label="Fecha del pago" type="date" value={v.fechaPago ?? ''} onChange={(e) => setField('fechaPago', e.target.value)} className="input-form" /></Field>
        </div>
        {(v.pagosRecibidos ?? 0) > 0 && v.estadoPago !== 'pagado' && <p className="field-hint">Del resto ya se han cobrado {fmt(v.pagosRecibidos ?? 0)}.</p>}
      </section>
    </FormGroup></div>
  </>;
}
