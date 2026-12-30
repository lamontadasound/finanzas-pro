import { useCuentasCaja } from '../../hooks/useCuentasCaja';
import { sublineaDeCuenta, type CuentaCaja } from '../../lib/caja';
import type { SublineaId } from '../../lib/sublineas';

/** Cuenta de caja de La Montada por la que entra o sale el dinero. Con `sublinea`, solo las de ese apartado. No se muestra si no hay cuentas. */
export function CuentaSelect({ value, onChange, label = 'Cuenta', className, labelClassName = 'label-form', sublinea }: { sublinea?: SublineaId; value?: string; onChange: (id: string | undefined, cuenta?: CuentaCaja) => void; label?: string; className?: string; labelClassName?: string }) {
  const cuentas = useCuentasCaja();
  if (!cuentas.length) return null;
  return (
    <label className={`${labelClassName} ${className ?? ''}`}>{label}
      <select className="input-form mt-1" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined, cuentas.find((c) => c.id === e.target.value))}>
        <option value="">Sin indicar</option>
        {cuentas.filter((c) => c.id === value || (c.activa && (!sublinea || sublineaDeCuenta(c) === sublinea))).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
      </select>
    </label>
  );
}
