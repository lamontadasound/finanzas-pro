import { useMemo, useState } from 'react';
import { Chips, Money, Pill, Widget } from '../kit';
import { GlowCard } from '../kit/dash';
import { useStore } from '../../store/useStore';
import type { CuentaPersonal, MovPersonal } from '../../lib/personal';
import { ganadoPorMes } from '../../lib/personalPlan';
import { PERIODOS, analizarGastos, consejosGasto, mesesDe, type Grupo, type Periodo } from '../../lib/personalGastos';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const TONO = { bien: ['positive', 'Bien'], ojo: ['warning', 'Ojo'], info: ['info', 'Nota'] } as const;

function Ranking({ filas, vacio, max = 8 }: { filas: Grupo[]; vacio: string; max?: number }) {
  const [todos, setTodos] = useState(false);
  if (!filas.length) return <p className="text-ink-3 text-[14px]">{vacio}</p>;
  return <>
    <ol className="space-y-3">{(todos ? filas : filas.slice(0, max)).map((f) => <li key={f.nombre} className="text-[14px]">
      <div className="flex justify-between gap-3"><span className="min-w-0 truncate">{f.nombre} <small className="text-ink-3">{f.veces} {f.veces === 1 ? 'vez' : 'veces'}</small></span><span className="num whitespace-nowrap">{eur(f.importe)} <small className="text-ink-3">{f.pct} %</small></span></div>
      <div className="h-2 rounded-full bg-black/[.06] mt-1"><div className="h-2 rounded-full bg-[var(--m1)]" style={{ width: `${Math.max(2, (f.importe / filas[0].importe) * 100)}%` }} /></div></li>)}</ol>
    {filas.length > max && <button type="button" className="text-[13.5px] underline mt-3" onClick={() => setTodos(!todos)}>{todos ? 'Ver menos' : `Ver los ${filas.length}`}</button>}
  </>;
}

/** En qué se va el dinero y dónde se puede recortar. `movs` ya viene filtrado por tarjeta. */
export function EnQueGasto({ movs, todos, cuentas, mes, hoy, negocio }: { movs: MovPersonal[]; /** Sin filtrar: hacen falta para saber lo que hay en cada cuenta. */ todos: MovPersonal[]; cuentas: CuentaPersonal[]; mes: string; hoy: string; negocio: boolean }) {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const ingresos = useStore((s) => s.ingresos), gastos = useStore((s) => s.gastos), gastosEvento = useStore((s) => s.gastosEvento), socios = useStore((s) => s.socios), movimientos = useStore((s) => s.movimientosSocios);
  const meses = useMemo(() => mesesDe(periodo, mes), [periodo, mes]);
  const a = useMemo(() => analizarGastos(movs, meses, hoy), [movs, meses, hoy]);
  const cs = useMemo(() => {
    const avisos = consejosGasto(todos, cuentas, meses, hoy).filter((x) => x.titulo.startsWith('No llega'));
    return [...avisos, ...consejosGasto(movs, [], meses, hoy)];
  }, [movs, todos, cuentas, meses, hoy]);
  const ganado = useMemo(() => (negocio ? ganadoPorMes({ ingresos, gastos, gastosEvento, socios, movimientos }, meses).reduce((t, x) => t + x.dj + x.realMadrid + x.montada, 0) : 0), [negocio, ingresos, gastos, gastosEvento, socios, movimientos, meses]);
  return <>
    <div className="mb-4"><Chips label="Periodo" value={periodo} onChange={setPeriodo} options={PERIODOS} /></div>
    <div className="dash">
      <GlowCard className="d-6">
        <p className="text-[13px] opacity-70">Has gastado</p>
        <p className="hero-value mt-4"><Money value={a.total} /></p>
        <div className="mt-auto pt-6 flex flex-wrap gap-x-8 gap-y-3 text-[13px]">
          {negocio && <span><span className="opacity-60 block">Has cobrado, sin IVA</span><b className="num text-[19px]"><Money value={ganado} /></b></span>}
          <span><span className="opacity-60 block">Podías evitar</span><b className="num text-[19px]"><Money value={a.evitable} /></b></span>
          {a.meses > 1 && <span><span className="opacity-60 block">Media al mes</span><b className="num text-[19px]"><Money value={a.total / a.meses} /></b></span>}
        </div>
      </GlowCard>
      <Widget className="d-6" title="Dónde puedes recortar" delay={0.04}>
        <ul className="space-y-3">{cs.map((x) => <li key={x.titulo} className="flex gap-3 items-start text-[14px]"><Pill tone={TONO[x.tono][0]}>{TONO[x.tono][1]}</Pill><span><b className="block">{x.titulo}</b><span className="text-ink-2">{x.texto}</span></span></li>)}</ul>
        <p className="text-[12px] text-ink-3 mt-4">Cuentas hechas con lo que apuntas. Orienta para gastar menos; no sustituye a un asesor financiero.</p>
      </Widget>
      <Widget className="d-6" title="Por categoría" delay={0.08}><Ranking filas={a.categorias} vacio="Sin gastos en este periodo." /></Widget>
      <Widget className="d-6" title="Por sitio" delay={0.1}><Ranking filas={a.sitios} vacio="Escribe dónde has comprado al apuntar el gasto y saldrá aquí." /></Widget>
      {a.evitables.length > 0 && <Widget title="Lo que podías evitar" delay={0.12}><Ranking filas={a.evitables} vacio="" /></Widget>}
    </div>
  </>;
}
