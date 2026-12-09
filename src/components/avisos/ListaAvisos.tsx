import { useState } from 'react';
import { Link } from 'react-router-dom';
import { agruparAvisos, type Aviso } from '../../lib/avisos';

/** Avisos agrupados por tipo, con los primeros de cada grupo y un «ver todos». */
export function ListaAvisos({ avisos, max = 4, onIr }: { avisos: Aviso[]; max?: number; onIr?: () => void }) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const grupos = agruparAvisos(avisos);
  if (!grupos.length) return <p className="text-[13.5px] text-ink-3">Todo en orden: no hay avisos.</p>;
  return (
    <div className="space-y-4">
      {grupos.map((g) => {
        const todo = abiertos.has(g.tipo);
        const vis = todo ? g.avisos : g.avisos.slice(0, max);
        return (
          <section key={g.tipo}>
            <h3 className="text-[13px] font-semibold flex justify-between gap-2"><span>{g.titulo}</span><span className="num text-ink-3">{g.avisos.length}</span></h3>
            <ul className="mt-1 space-y-1">
              {vis.map((a) => (
                <li key={`${a.tipo}:${a.id}`}>
                  <Link to={a.ruta} onClick={onIr} className="block rounded-lg px-2 py-1.5 hover:bg-black/[.04]">
                    <span className="block text-[13.5px] truncate">{a.titulo}</span>
                    <span className="block text-[12.5px] text-ink-3">{a.detalle}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {g.avisos.length > max && <button type="button" className="text-[12.5px] underline text-ink-3 mt-1" onClick={() => setAbiertos((s) => { const n = new Set(s); if (todo) n.delete(g.tipo); else n.add(g.tipo); return n; })}>{todo ? 'Ver menos' : `Ver los ${g.avisos.length}`}</button>}
          </section>
        );
      })}
    </div>
  );
}
