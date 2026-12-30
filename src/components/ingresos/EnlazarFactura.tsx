import { useMemo } from 'react';
import { Field } from '../kit';
import { sugerirEventos } from '../../lib/facturaEventos';
import type { Factura, Ingreso } from '../../types';

const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);

/** Elegir una factura ya emitida para el evento. Primero salen las que más se parecen. */
export function EnlazarFactura({ facturas, evento, enlazadas, value, onChange }: { facturas: Factura[]; evento: Partial<Ingreso>; enlazadas: Factura[]; value: string; onChange: (f: Factura | undefined) => void }) {
  const { parecidas, resto } = useMemo(() => {
    const libres = facturas.filter((f) => !enlazadas.some((x) => x.id === f.id)).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const i = { cliente: '', concepto: '', baseImponible: 0, fechaEvento: '', ...evento } as Ingreso;
    const puntos = new Map(libres.map((f) => [f.id, i.cliente || i.concepto ? sugerirEventos(f, [i])[0]?.puntos ?? 0 : 0]));
    const p = libres.filter((f) => puntos.get(f.id)! > 0).sort((a, b) => puntos.get(b.id)! - puntos.get(a.id)!).slice(0, 5);
    return { parecidas: p, resto: libres.filter((f) => !p.includes(f)) };
  }, [facturas, enlazadas, evento]);
  const opcion = (f: Factura) => <option key={f.id} value={f.id}>{f.numero} · {f.cliente} · {eur(f.total)}</option>;
  return (
    <Field label={enlazadas.length ? 'Enlazar otra factura' : 'Enlazar una factura'} wide hint={enlazadas.length ? `Ya enlazada: ${enlazadas.map((f) => f.numero).join(', ')}` : 'Pone sola el número, la fecha y el cliente de la Base de datos'}>
      <select className="input-form" value={value} onChange={(e) => onChange(facturas.find((f) => f.id === e.target.value))}>
        <option value="">Elegir factura…</option>
        {parecidas.length > 0 && <optgroup label="Se parecen a este evento">{parecidas.map(opcion)}</optgroup>}
        {resto.length > 0 && <optgroup label={parecidas.length ? 'Las demás' : 'Facturas emitidas'}>{resto.map(opcion)}</optgroup>}
      </select>
    </Field>
  );
}
