import { useCuentasCaja } from '../../hooks/useCuentasCaja';

/** Cuenta de caja de La Montada por la que entra o sale el dinero. No se muestra si no hay cuentas. */
export function CuentaSelect({ value, onChange, label = 'Cuenta', className, labelClassName = 'label-form' }: { value?: string; onChange: (id: string | undefined) => void; label?: string; className?: string; labelClassName?: string }) {
  const cuentas = useCuentasCaja();
  if (!cuentas.length) return null;
  return (
    <label className={`${labelClassName} ${className ?? ''}`}>{label}
      <select className="input-form mt-1" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">Sin indicar</option>
        {cuentas.filter((c) => c.activa || c.id === value).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
      </select>
    </label>
  );
}
