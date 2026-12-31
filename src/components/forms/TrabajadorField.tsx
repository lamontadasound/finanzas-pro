import { RELACIONES } from '../../lib/contratoTrabajador';
import type { TrabajadorGasto } from '../../lib/trabajadores';
import { useTrabajadores } from './useTrabajadores';

/** «Trabajador»: al elegirlo se ponen solos su nombre, su IVA y su IRPF, y el pago sale en su ficha. */
export function TrabajadorField({ value, onChange, className }: { value?: string; onChange: (t: TrabajadorGasto | undefined) => void; className?: string }) {
  const lista = useTrabajadores();
  if (!lista.length) return null;
  return <label className={`label-form ${className ?? ''}`}>Trabajador
    <select aria-label="Trabajador" className="input-form mt-1" value={value ?? ''} onChange={(e) => onChange(lista.find((t) => t.id === e.target.value))}>
      <option value="">Ninguno</option>
      {lista.map((t) => <option key={t.id} value={t.id}>{t.nombre} · {RELACIONES[t.relacion]}</option>)}
    </select>
  </label>;
}
