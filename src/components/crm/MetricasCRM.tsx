import { motion } from 'framer-motion';
import { Widget } from '../kit';
import { fmtShort } from '../../utils/helpers';
import { metricasCRM, textoRespuesta, type GrupoCRM } from '../../lib/crm';
import type { Lead } from '../../lib/soundLeads';

const pct = (n: number) => `${n.toLocaleString('es-ES')}%`;
const Vacio = () => <p className="text-ink-3 text-[14px]">Sin datos este año.</p>;
/** Barra: lo convertido en color, el resto en claro. */
const Barra = ({ a, b, max }: { a: number; b: number; max: number }) => (
  <div className="h-2.5 rounded-full bg-black/[.05] overflow-hidden flex">
    {[[a, 'var(--tint-a)'], [b, 'color-mix(in srgb, var(--tint-b) 35%, #fff)']].map(([n, c], i) => <motion.span key={i} className="h-full" style={{ background: c as string }} initial={{ width: 0 }} animate={{ width: `${(100 * (n as number)) / (max || 1)}%` }} transition={{ type: 'spring', bounce: 0, duration: 0.8 }} />)}
  </div>
);
const Grupos = ({ gs, importe }: { gs: GrupoCRM[]; importe?: boolean }) => {
  const max = Math.max(1, ...gs.map((g) => g.total));
  return gs.length ? (
    <div className="space-y-3.5">{gs.map((g) => (
      <div key={g.clave}>
        <div className="flex justify-between gap-3 text-[14px] mb-1.5"><span className={g.clave.startsWith('Sin ') ? 'text-ink-3' : 'font-medium'}>{g.clave}</span>
          <span className="text-ink-3 text-right"><b className="text-ink num">{g.total}</b> · {pct(g.conversion)} convierten{g.conversionConocida != null && g.cerrados + g.pendientes > 0 && <> ({pct(g.conversionConocida)} con resultado)</>}{importe && g.importeMedio != null && <> · media <span className="num">{fmtShort(g.importeMedio)}</span></>}</span></div>
        <Barra a={g.convertidos} b={g.total - g.convertidos} max={max} />
      </div>))}</div>
  ) : <Vacio />;
};
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function MetricasCRM({ leads }: { leads: Lead[] }) {
  const m = metricasCRM(leads), maxMotivo = Math.max(1, ...m.motivos.map((x) => x.n)), maxCelda = Math.max(1, ...m.canalPorMes.flatMap((x) => Object.values(x.canales)));
  const t = m.total;
  return <>
    <Widget className="span-full" title="Resultado de los leads">
      {t.total === 0 ? <Vacio /> : <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
        {([['Convertidos', t.convertidos], ['Perdidos', t.perdidos], ['Cerrados', t.cerrados], ['Pendientes', t.pendientes]] as const).map(([k, n]) => <div key={k}><p className="metric-label">{k}</p><p className="metric-value num">{n}</p>{k === 'Cerrados' && <p className="metric-foot">sin saber el resultado</p>}</div>)}
        <div><p className="metric-label">Conversión sobre todos</p><p className="metric-value num">{pct(t.conversion)}</p><p className="metric-foot">{t.convertidos} de {t.total}</p></div>
        <div><p className="metric-label">Con resultado conocido</p><p className="metric-value num">{t.conversionConocida == null ? '—' : pct(t.conversionConocida)}</p><p className="metric-foot">{t.convertidos} de {t.convertidos + t.perdidos} (convertidos + perdidos)</p></div>
      </div>}
    </Widget>
    <Widget className="span-full" title="Quién cierra más">
      {m.personas.length === 0 ? <Vacio /> : <div className="overflow-x-auto"><table className="w-full text-[14px] min-w-[760px]">
        <thead><tr className="text-left text-[12.5px] text-ink-3"><th className="font-medium py-1.5">Persona</th>{['Atendidos', 'Convertidos', 'Perdidos', 'Cerrados', '% conversión', '% con resultado', 'Importe ganado', '1.ª respuesta'].map((t) => <th key={t} className="font-medium text-right pl-3">{t}</th>)}</tr></thead>
        <tbody>{m.personas.map((p) => <tr key={p.clave} className="border-t border-black/[.06]">
          <td className={`py-2.5 ${p.clave === 'Sin asignar' ? 'text-ink-3' : 'font-medium'}`}>{p.clave}</td><td className="text-right num">{p.total}</td><td className="text-right num">{p.convertidos}</td><td className="text-right num">{p.perdidos}</td><td className="text-right num">{p.cerrados}</td><td className="text-right num">{pct(p.conversion)}</td><td className="text-right num">{p.conversionConocida == null ? '—' : pct(p.conversionConocida)}</td><td className="text-right num">{fmtShort(p.importe)}</td><td className="text-right text-ink-3">{textoRespuesta(p.respuestaHoras, p.respuestaExacta)}</td>
        </tr>)}</tbody></table></div>}
    </Widget>
    <Widget className="span-2" title="Canales de entrada"><Grupos gs={m.canales} /></Widget>
    <Widget className="span-2" title="Lo que más piden"><Grupos gs={m.servicios} importe /></Widget>
    <Widget className="span-full" title="Leads por canal y mes">
      {m.canalPorMes.length === 0 ? <Vacio /> : <div className="overflow-x-auto"><table className="w-full text-[13px] min-w-[480px]">
        <thead><tr className="text-[12.5px] text-ink-3"><th />{m.canalPorMes.map((x) => <th key={x.mes} className="font-medium py-1.5 text-center">{MES[Number(x.mes.slice(5)) - 1]}</th>)}</tr></thead>
        <tbody>{m.canales.map((c) => <tr key={c.clave}><td className="pr-3 py-1 whitespace-nowrap font-medium">{c.clave}</td>{m.canalPorMes.map((x) => { const n = x.canales[c.clave]; return <td key={x.mes} className="p-0.5"><div className="rounded-md text-center py-1.5 num" style={n ? { background: `color-mix(in srgb, var(--tint-b) ${12 + Math.round((45 * n) / maxCelda)}%, #fff)` } : undefined}>{n || '·'}</div></td>; })}</tr>)}
          <tr className="border-t border-black/[.06]"><td className="pr-3 py-1.5 text-ink-3">Total</td>{m.canalPorMes.map((x) => <td key={x.mes} className="text-center num font-medium">{x.total}</td>)}</tr></tbody></table></div>}
    </Widget>
    <Widget className="span-2" title="Por qué se pierden">
      {m.motivos.length === 0 ? <p className="text-ink-3 text-[14px]">Ningún lead perdido este año.</p> : <div className="space-y-3.5">{m.motivos.map((x) => <div key={x.motivo}><div className="flex justify-between text-[14px] mb-1.5"><span className="font-medium">{x.motivo}</span><b className="num">{x.n}</b></div><Barra a={x.n} b={0} max={maxMotivo} /></div>)}</div>}
    </Widget>
    <Widget className="span-2" title="Conversión según la primera respuesta"><Grupos gs={m.porRespuesta} /></Widget>
    <Widget className="span-2" title="Presupuesto medio">
      <div className="grid grid-cols-2 gap-4">{([['Ganado', m.presupuestoMedio.ganado, m.presupuestoMedio.nGanado], ['Perdido', m.presupuestoMedio.perdido, m.presupuestoMedio.nPerdido]] as const).map(([t, v, n]) => <div key={t}><p className="metric-label">{t}</p><p className="metric-value">{v == null ? '—' : fmtShort(v)}</p><p className="metric-foot">{n} con importe</p></div>)}</div>
    </Widget>
    {m.recomendadores.length > 0 && <Widget className="span-2" title="Quién recomienda"><Grupos gs={m.recomendadores} /></Widget>}
  </>;
}
