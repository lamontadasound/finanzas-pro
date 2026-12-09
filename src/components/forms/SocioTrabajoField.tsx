import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { socioEnTexto, sociosMontada } from '../../lib/sociosTrabajo';

/**
 * Campo «Socio»: marca el gasto como pago a un socio por su trabajo.
 * Si el concepto o el proveedor nombran a un socio, propone marcarlo.
 */
export function SocioTrabajoField({ value, onChange, texto, className }: { value?: string; onChange: (socioId: string | undefined) => void; texto?: string; className?: string }) {
  const socios = sociosMontada(useStore((s) => s.socios));
  const [descartado, setDescartado] = useState<string | null>(null);
  const sugerido = !value ? socioEnTexto(texto, socios) : undefined;
  return (
    <div className={className}>
      <label className="label-form" htmlFor="gasto-socio">Socio <span className="text-ink-4 font-normal">(si se le paga por trabajar)</span></label>
      <select id="gasto-socio" className="input-form" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">Ninguno</option>
        {socios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        {value && !socios.some((s) => s.id === value) && <option value={value}>Socio anterior</option>}
      </select>
      {sugerido && descartado !== sugerido.id && (
        <p className="text-[12.5px] mt-1.5 flex flex-wrap items-center gap-2" role="status">
          ¿Es un pago a <b>{sugerido.nombre}</b> por su trabajo?
          <button type="button" className="underline" onClick={() => onChange(sugerido.id)}>Marcar</button>
          <button type="button" className="underline text-ink-3" onClick={() => setDescartado(sugerido.id)}>No</button>
        </p>
      )}
    </div>
  );
}
