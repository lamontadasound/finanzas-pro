import { useId, useState, type PointerEvent, type ReactNode } from 'react';
import { motion, useReducedMotion, useSpring } from 'framer-motion';
import { area, curveMonotoneX, line } from 'd3-shape';
import { fmtShort } from '../../utils/helpers';

const spring = { type: 'spring' as const, bounce: 0, duration: 0.8 };
const MESES = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MESES_LARGOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Curva del año dentro de la tarjeta: se dibuja al entrar. Es un adorno, las cifras están en las barras. */
const Curva = ({ serie }: { serie: number[] }) => {
  const id = useId();
  if (!serie.some((v) => v !== 0)) return null;
  const min = Math.min(0, ...serie), max = Math.max(0, ...serie), alto = (v: number) => 92 - ((v - min) / (max - min)) * 84;
  const x = (i: number) => (i / (serie.length - 1)) * 300;
  const trazo = line<number>().x((_, i) => x(i)).y(alto).curve(curveMonotoneX)(serie) ?? '';
  const relleno = area<number>().x((_, i) => x(i)).y0(100).y1(alto).curve(curveMonotoneX)(serie) ?? '';
  return (
    <svg className="glow-curva" viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--m1)" stopOpacity=".5" /><stop offset="1" stopColor="var(--m1)" stopOpacity="0" /></linearGradient></defs>
      <motion.path d={relleno} fill={`url(#${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9, duration: 0.8 }} />
      <motion.path key={trazo} d={trazo} fill="none" stroke="var(--m1)" strokeWidth={2.5} strokeLinecap="round" vectorEffect="non-scaling-stroke"
        initial={{ clipPath: 'inset(-10% 100% -10% 0)' }} animate={{ clipPath: 'inset(-10% 0% -10% 0)' }} transition={{ duration: 1.5, ease: [0.22, 1, 0.36, 1], delay: 0.25 }} />
    </svg>
  );
};

/** Tarjeta protagonista: negra, con la luz del color del espacio, que respira y sigue al puntero. */
export const GlowCard = ({ children, className = '', delay = 0, label, serie }: { children: ReactNode; className?: string; delay?: number; label?: string; serie?: number[] }) => {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 60, damping: 18 });
  const y = useSpring(0, { stiffness: 60, damping: 18 });
  const mover = (e: PointerEvent<HTMLElement>) => {
    if (reduce || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set(((e.clientX - r.left) / r.width - 0.5) * 70);
    y.set(((e.clientY - r.top) / r.height - 0.5) * 50);
  };
  return (
    <motion.section
      aria-label={label}
      className={`glow-card ${className}`}
      initial={{ opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', bounce: 0, duration: 0.7, delay }}
      onPointerMove={mover}
      onPointerLeave={() => { x.set(0); y.set(0); }}
    >
      <motion.span className="mesh" aria-hidden style={{ x, y }}><i /><i /></motion.span>
      {serie && <Curva serie={serie} />}
      <div className="relative h-full flex flex-col">{children}</div>
    </motion.section>
  );
};

/** Regla de meses: rayitas y un marcador que se desliza hasta el elegido. */
export const MonthRuler = ({ value, onChange, label = 'Mes' }: { value: number; onChange: (mes: number) => void; label?: string }) => (
  <div role="tablist" aria-label={label} className="ruler">
    <svg className="ruler-ticks" viewBox="0 0 48 20" preserveAspectRatio="none" aria-hidden>
      {Array.from({ length: 48 }, (_, i) => <line key={i} x1={i} x2={i} y1={i % 4 ? 9 : 0} y2={20} data-mes={i % 4 === 0} />)}
    </svg>
    {MESES_LARGOS.map((m, i) => (
      <button key={m} role="tab" aria-selected={i === value} aria-label={new Date(2026, i, 1).toLocaleDateString('es-ES', { month: 'long' })} onClick={() => onChange(i)}>
        <span>{m.slice(0, 1)}</span>
        {i === value && <motion.i layoutId="ruler-mark" className="ruler-mark" transition={{ type: 'spring', bounce: 0.25, duration: 0.55 }} />}
      </button>
    ))}
  </div>
);

export interface DotRow { label: string; values: number[] }

/** Matriz de puntos: filas por categoría, columnas por mes, tono según importe. */
export const DotMatrix = ({ rows }: { rows: DotRow[] }) => {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...rows.flatMap((r) => r.values));
  const nivel = (v: number) => (v <= 0 ? 0 : v < max * 0.2 ? 1 : v < max * 0.55 ? 2 : 3);
  return (
    <div>
      <div className="dots" role="table" aria-label="Gastos por categoría y mes">
        {rows.map((r, ri) => (
          <div key={r.label} className="dots-row" role="row">
            <span className="dots-label" role="rowheader">{r.label}</span>
            {r.values.map((v, i) => (
              <motion.span
                key={i} role="cell" className="dot" data-level={nivel(v)}
                aria-label={`${r.label}, ${MESES_LARGOS[i]}: ${fmtShort(v)}`}
                initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                whileHover={{ scale: 1.25 }}
                transition={{ type: 'spring', bounce: 0.3, duration: 0.5, delay: 0.1 + ri * 0.04 + i * 0.015 }}
                onMouseEnter={() => setHover(`${r.label} · ${MESES_LARGOS[i]} · ${fmtShort(v)}`)}
                onMouseLeave={() => setHover(null)}
              />
            ))}
          </div>
        ))}
        <div className="dots-row dots-foot" aria-hidden>
          <span className="dots-label" />
          {MESES.map((m, i) => <span key={i} className="dots-month">{m}</span>)}
        </div>
      </div>
      <p className="mt-2 h-4 text-[12px] text-ink-3 num">{hover}</p>
    </div>
  );
};

/** Barras anchas rayadas: cobrado abajo y por cobrar arriba, con tooltip por mes. */
export const StripedBars = ({ data, year, height = 210, labels = ['Cobrado', 'Por cobrar'], selected, onSelect }: {
  data: { cobrado: number; pendiente: number }[]; year: number; height?: number;
  labels?: [string, string]; selected?: number; onSelect?: (mes: number) => void;
}) => {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.cobrado + d.pendiente));
  const now = new Date();
  const actual = now.getFullYear() === year ? now.getMonth() : -1;
  return (
    <div>
      <div className="sbars" style={{ height }} onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          const total = d.cobrado + d.pendiente;
          return (
            <div key={i} className="sbar-col" onMouseEnter={() => setHover(i)} onClick={() => { setHover(i); onSelect?.(i); }}>
              {hover === i && total > 0 && (
                <motion.div className="chart-tip sbar-tip" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                  style={{ bottom: `calc(${(total / max) * 100}% + 10px)`, ...(i < 2 ? { left: 0 } : i > 9 ? { right: 0 } : { left: '50%', translateX: '-50%' }) }}>
                  <p className="font-semibold">{MESES_LARGOS[i]} {year}</p>
                  <p className="flex justify-between gap-3"><span className="text-ink-3">{labels[0]}</span><b className="num">{fmtShort(d.cobrado)}</b></p>
                  {d.pendiente > 0 && <p className="flex justify-between gap-3"><span className="text-ink-3">{labels[1]}</span><b className="num">{fmtShort(d.pendiente)}</b></p>}
                </motion.div>
              )}
              {hover == null && total > 0 && (selected != null ? i === selected : i === actual) && (
                <motion.span className="sbar-tag num" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }}
                  style={{ bottom: `calc(${(total / max) * 100}% + 8px)`, ...(i < 1 ? { left: 0 } : i > 10 ? { right: 0 } : { left: '50%', translateX: '-50%' }) }}>
                  {fmtShort(total)}
                </motion.span>
              )}
              <motion.div
                className="sbar" data-current={selected != null ? i === selected : i === actual}
                initial={{ height: 0 }}
                animate={{ height: `${(total / max) * 100}%`, opacity: hover != null && hover !== i ? 0.45 : 1 }}
                transition={{ ...spring, delay: 0.1 + i * 0.03 }}
              >
                {d.pendiente > 0 && <span className="sbar-pend" style={{ height: `${(d.pendiente / total) * 100}%` }} />}
                <span className="sbar-cob" />
              </motion.div>
            </div>
          );
        })}
      </div>
      <div className="flex mt-2">
        {MESES_LARGOS.map((m, i) => <span key={m} className={`flex-1 text-center text-[11px] ${i === actual ? 'font-semibold text-ink' : 'text-ink-3'}`}>{m}</span>)}
      </div>
    </div>
  );
};

/** Medidor semicircular de marcas: se rellena hasta el porcentaje indicado. */
export const TickGauge = ({ percent, label }: { percent: number; label: string }) => {
  const TICKS = 36;
  const on = Math.round((Math.min(100, Math.max(0, percent)) / 100) * TICKS);
  return (
    <div className="gauge" role="img" aria-label={`${label}: ${percent}%`}>
      <svg viewBox="0 0 200 112" className="w-full">
        {Array.from({ length: TICKS }, (_, i) => {
          const a = Math.PI - (i / (TICKS - 1)) * Math.PI;
          const x1 = 100 + Math.cos(a) * 66, y1 = 104 - Math.sin(a) * 66;
          const x2 = 100 + Math.cos(a) * 92, y2 = 104 - Math.sin(a) * 92;
          return (
            <motion.line
              key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={5} strokeLinecap="round"
              stroke={i < on ? 'var(--tint-a)' : 'rgb(0 0 0 / .08)'}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 + i * 0.018 }}
            />
          );
        })}
      </svg>
      <div className="gauge-center">
        <b className="num">{percent}%</b>
        <small>{label}</small>
      </div>
    </div>
  );
};
