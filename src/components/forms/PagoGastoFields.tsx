import { elegirDia, elegirProveedor, hoyISO, importeRetencion } from '../../lib/pagoGasto';

const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);

type Pago = { estadoPago?: 'pendiente' | 'pagado'; fechaPago?: string };
/** Día en que se cobra el gasto: al llegar, se resta solo de la cuenta. */
export function DiaCobroField({ value, onChange }: { value: Pago; onChange: (p: Pago) => void }) {
  const futuro = !!value.fechaPago && value.fechaPago.slice(0, 10) > hoyISO();
  return (
    <label className="label-form">Día en que se cobra
      <input type="date" className="input-form mt-1" value={value.fechaPago?.slice(0, 10) ?? ''} onChange={(e) => onChange(elegirDia(e.target.value || undefined))} />
      <span className="block text-[11px] text-ink-3 font-normal mt-1">{futuro ? 'Ese día se resta solo de la cuenta. Hasta entonces sale en Por pagar.' : 'Si es más adelante, se resta solo cuando llegue.'}</span>
    </label>
  );
}

type Proveedor = { tipoProveedor?: 'empresa' | 'autonomo'; porcentajeRetencion?: number };
/** ¿Factura de empresa o de autónomo? El autónomo lleva retención, que se descuenta de lo que se le paga. */
export function ProveedorRetencionFields({ value, base, total, onChange }: { value: Proveedor; base: number; total: number; onChange: (p: Proveedor) => void }) {
  const ret = importeRetencion(value, base);
  return (
    <div className="col-span-2 field-wide grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
      <label className="label-form">Se paga a
        <select aria-label="Tipo de proveedor" className="input-form mt-1" value={value.tipoProveedor ?? ''} onChange={(e) => onChange(elegirProveedor((e.target.value || undefined) as Proveedor['tipoProveedor'], value.porcentajeRetencion))}>
          <option value="">Sin indicar</option><option value="empresa">Empresa</option><option value="autonomo">Autónomo</option>
        </select>
      </label>
      {value.tipoProveedor === 'autonomo' && <>
        <label className="label-form">Retención (%)
          <input aria-label="Porcentaje de retención" type="number" inputMode="decimal" min="0" max="50" step="0.5" className="input-form num mt-1" value={value.porcentajeRetencion ?? ''} onChange={(e) => onChange({ tipoProveedor: 'autonomo', porcentajeRetencion: e.target.value === '' ? undefined : Math.min(50, Math.max(0, Number(e.target.value))) })} />
        </label>
        <div className="label-form">Retención<div className="readout num mt-1">−{eur(ret)}</div></div>
        <div className="label-form">Se le paga<div className="readout num font-semibold mt-1">{eur(total - ret)}</div></div>
      </>}
    </div>
  );
}
