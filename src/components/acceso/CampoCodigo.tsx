import { useId } from 'react';
import { LARGO_MAX } from '../../lib/codigoAcceso';

export const CampoCodigo = ({ label, value, onChange, autoFocus, disabled }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; disabled?: boolean }) => {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-xs font-medium text-gray-600 mb-1.5 block">{label}</label>
      <input
        id={id} type="password" inputMode="numeric" autoComplete="off" autoFocus={autoFocus} disabled={disabled}
        value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, LARGO_MAX))}
        className="w-full border border-gray-300 rounded-lg px-3 py-3 text-center text-2xl tracking-[0.5em] text-gray-900 outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-500/10 transition-colors disabled:opacity-50"
      />
    </div>
  );
};
