import { useMemo, useState } from 'react';
import { Widget, Btn } from '../kit';
import { useStore } from '../../store/useStore';
import { useAuthStore } from '../../store/useAuthStore';
import { resolveLinea } from '../../config/resolveLinea';
import { cobradoPorTrabajo, socioEnTexto, sociosMontada } from '../../lib/sociosTrabajo';
import { trimestre } from '../../lib/repartoTrimestre';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);

/** Lo que cada socio ha cobrado por trabajar (gastos marcados con su nombre), aparte de los repartos de beneficio. */
export function CobradoPorTrabajo({ year, q }: { year: number; q: 1 | 2 | 3 | 4 }) {
  const store = useStore();
  const socios = sociosMontada(store.socios);
  const gastos = useMemo(() => [
    ...store.gastos.filter((g) => resolveLinea(g) === 'montada_sound'),
    ...store.gastosEvento.filter((g) => g.area === 'montada'),
  ], [store.gastos, store.gastosEvento]);
  const t = trimestre(year, q);
  const anio = cobradoPorTrabajo(gastos, `${year}-01-01`, `${year}-12-31`);
  const trim = cobradoPorTrabajo(gastos, t.inicio, t.fin);
  return (
    <Widget title="Cobrado por trabajar">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {socios.map((s) => (
          <div key={s.id} className="rounded-xl border border-black/10 p-3">
            <p className="font-medium">{s.nombre}</p>
            <p className="num text-[22px] font-semibold mt-1">{eur(anio.get(s.id) ?? 0)}</p>
            <p className="text-[12.5px] text-ink-3">en {year} · {t.etiqueta}: <span className="num">{eur(trim.get(s.id) ?? 0)}</span></p>
          </div>
        ))}
      </div>
      <p className="text-[12px] text-ink-3 mt-3">Pagos por su trabajo (DJ, técnico, montaje…) sin IVA, de los gastos marcados con el socio. No cuentan como reparto de beneficio.</p>
    </Widget>
  );
}

/** Marca de una vez los gastos antiguos cuyo concepto o proveedor nombra a un socio. */
export function MarcarGastosSocios() {
  const store = useStore();
  const canEdit = useAuthStore((s) => s.canEditLinea('montada_sound'));
  const socios = sociosMontada(store.socios);
  const candidatos = useMemo(() => [
    ...store.gastos.filter((g) => resolveLinea(g) === 'montada_sound' && !g.socioId).map((g) => ({ tipo: 'general' as const, g, socio: socioEnTexto(`${g.concepto} ${g.proveedor ?? ''}`, socios) })),
    ...store.gastosEvento.filter((g) => g.area === 'montada' && !g.socioId).map((g) => ({ tipo: 'evento' as const, g, socio: socioEnTexto(`${g.concepto} ${g.proveedor ?? ''}`, socios) })),
  ].filter((c) => c.socio).sort((a, b) => b.g.fecha.localeCompare(a.g.fecha)), [store.gastos, store.gastosEvento, socios]);
  const [quitados, setQuitados] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [abierto, setAbierto] = useState(false);
  if (!canEdit || candidatos.length === 0) return null;
  const elegidos = candidatos.filter((c) => !quitados.has(c.g.id));

  const marcar = async () => {
    setBusy(true); setMensaje('');
    let ok = 0, fallos = 0;
    for (const c of elegidos) {
      const hecho = c.tipo === 'general' ? await store.updateGasto(c.g.id, { socioId: c.socio!.id }) : await store.updateGastoEvento(c.g.id, { socioId: c.socio!.id });
      if (hecho) ok++; else fallos++;
    }
    setBusy(false);
    setMensaje(`Marcados ${ok} gastos${fallos ? `; ${fallos} no se pudieron guardar` : ''}.`);
  };

  return (
    <Widget title="Gastos antiguos de socios sin marcar" action={<Btn type="button" variant="ghost" onClick={() => setAbierto(!abierto)}>{abierto ? 'Ocultar' : `Revisar ${candidatos.length}`}</Btn>}>
      <p className="text-[13.5px] text-ink-2">Hay {candidatos.length} gastos cuyo concepto o proveedor nombra a un socio y todavía no están marcados.</p>
      {mensaje && <p role="status" className="text-[13.5px] mt-2">{mensaje}</p>}
      {abierto && <>
        <div className="mt-3 max-h-[420px] overflow-y-auto">
          {candidatos.map((c) => (
            <label key={c.g.id} className="list-row cursor-pointer">
              <input type="checkbox" checked={!quitados.has(c.g.id)} onChange={(e) => setQuitados((q) => { const n = new Set(q); if (e.target.checked) n.delete(c.g.id); else n.add(c.g.id); return n; })} />
              <span className="list-main"><b>{c.g.concepto}</b><small>{c.g.fecha} · {c.tipo === 'general' ? 'Gasto general' : 'Gasto de evento'}{c.g.proveedor ? ` · ${c.g.proveedor}` : ''}</small></span>
              <span className="text-[13px]">→ {c.socio!.nombre}</span>
            </label>
          ))}
        </div>
        <Btn type="button" variant="primary" className="mt-3" disabled={busy || elegidos.length === 0} onClick={() => void marcar()}>{busy ? 'Marcando…' : `Marcar ${elegidos.length} seleccionados`}</Btn>
      </>}
    </Widget>
  );
}
