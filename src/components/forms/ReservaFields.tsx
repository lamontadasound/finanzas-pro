import { Plus, X } from 'lucide-react';
import type { Ingreso } from '../../types';
import { Chips, Field } from '../kit';
import { reservasDe } from '../../lib/contabilidad';
import { VIAS, viaDe, type Via } from '../../lib/viaCobro';
import { conMetodo, sinIvaEnCobro } from '../../lib/cobros';
import { fmt } from '../../utils/helpers';
import { useConfirmStore } from '../../store/useConfirmStore';

const EMPTY_SECOND: Partial<Ingreso> = { reserva2: 0, fechaCobroReserva2: undefined, metodoPagoReserva2: undefined, reserva2IncluyeIva: undefined, cuentaReserva2: undefined };
/** Reservas del evento: cuánto, qué día y si fue en transferencia (con IVA) o en papel (sin IVA). */
export function ReservaFields({ value, onChange }: { value: Partial<Ingreso>; onChange: (patch: Partial<Ingreso>) => void }) {
  const confirm = useConfirmStore((s) => s.show);
  const count = value.tieneReserva ? value.numeroReservas ?? 1 : 0;
  const conIvaNueva = value.porcentajeIVA !== 0;
  const anadir = () => onChange(count === 0
    ? { tieneReserva: true, numeroReservas: 1, reservaIncluyeIva: value.reservaIncluyeIva ?? conIvaNueva }
    : { numeroReservas: 2, reserva2IncluyeIva: value.reserva2IncluyeIva ?? conIvaNueva });
  const quitar = (index: number) => {
    // Al quitar la primera habiendo dos, la segunda pasa a ser la primera.
    const patch: Partial<Ingreso> = index === 1 ? { numeroReservas: 1, ...EMPTY_SECOND }
      : count === 2 ? { numeroReservas: 1, reserva: value.reserva2, fechaCobroReserva: value.fechaCobroReserva2, metodoPagoReserva: value.metodoPagoReserva2, reservaIncluyeIva: value.reserva2IncluyeIva, cuentaReserva: value.cuentaReserva2, ...EMPTY_SECOND }
        : { tieneReserva: false, numeroReservas: 1, reserva: 0, fechaCobroReserva: undefined, metodoPagoReserva: undefined, reservaIncluyeIva: undefined, cuentaReserva: undefined };
    if (index === 1 ? value.reserva2 : value.reserva) confirm(`¿Quitar la reserva ${index + 1} de ${fmt(reservasDe(value)[index].total)}? El pendiente se vuelve a calcular.`, () => onChange(patch), { title: 'Quitar reserva', confirmLabel: 'Quitar' });
    else onChange(patch);
  };
  return <div className="field-wide space-y-3">
    {Array.from({ length: count }, (_, index) => {
      const second = index === 1, pago = second ? 'reserva2' : 'reserva';
      const dateKey = second ? 'fechaCobroReserva2' : 'fechaCobroReserva', methodKey = second ? 'metodoPagoReserva2' : 'metodoPagoReserva', ivaKey = second ? 'reserva2IncluyeIva' : 'reservaIncluyeIva';
      const label = `Reserva ${index + 1}`, d = reservasDe(value)[index];
      return <section key={index} aria-label={label} className="rounded-xl border border-black/10 p-3 space-y-3">
        <div className="flex items-center justify-between"><b className="text-[14px]">{count > 1 ? label : 'Reserva'}</b><button type="button" className="p-1 text-ink-3" aria-label={`Quitar ${label.toLowerCase()}`} onClick={() => quitar(index)}><X size={16} /></button></div>
        <Chips<Via> label={`${label}: se pagó en`} value={viaDe(value[methodKey])} onChange={(m) => onChange(conMetodo(value, pago, m as 'transferencia' | 'efectivo'))} options={VIAS} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Importe sin IVA (€)"><input aria-label={`${label}: importe base (€)`} className="input-form num" type="number" min="0" step="0.01" inputMode="decimal" value={value[pago] || ''} onChange={(e) => onChange({ [pago]: Math.max(0, Number(e.target.value) || 0) })} /></Field>
          <Field label="Día"><input aria-label={`${label}: fecha`} className="input-form" type="date" value={value[dateKey] ?? ''} onChange={(e) => onChange({ [dateKey]: e.target.value || undefined })} /></Field>
        </div>
        <LineaIva d={d} conIva={value[ivaKey]} onChange={(x) => onChange(x ? { [ivaKey]: true } : sinIvaEnCobro(value, pago))} />
      </section>;
    })}
    {count < 2 && <button type="button" className="btn btn-secondary" onClick={anadir}><Plus size={15} />{count ? 'Otra reserva' : 'Añadir reserva'}</button>}
  </div>;
}

/** «500,00 € + 105,00 € de IVA = 605,00 €», con un botón para cambiarlo si ese cobro es una excepción. */
export function LineaIva({ d, conIva, onChange }: { d: { base: number; iva: number; total: number }; conIva?: boolean; onChange: (x: boolean) => void }) {
  return <p className="flex flex-wrap justify-between gap-2 text-[13px] text-ink-2">
    <span className="num">{d.iva > 0 ? <>{fmt(d.base)} + {fmt(d.iva)} de IVA = <b>{fmt(d.total)}</b></> : <><b>{fmt(d.total)}</b> sin IVA</>}</span>
    <button type="button" className="underline text-ink-3" onClick={() => onChange(!conIva)}>{conIva ? 'Quitar IVA' : 'Poner IVA'}</button>
  </p>;
}
