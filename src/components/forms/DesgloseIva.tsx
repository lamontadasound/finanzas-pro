import type { Desglose } from '../../lib/contabilidad';
import { fmt } from '../../utils/helpers';

/** Base · IVA · Total cobrado, siempre en este orden. */
export const DesgloseIva = ({ d, total = 'Total cobrado', className = '' }: { d: Desglose; total?: string; className?: string }) => (
  <dl className={`grid grid-cols-3 gap-2 rounded-xl bg-black/[.04] px-3 py-2 text-[13px] ${className}`}>
    <div><dt className="text-ink-3">Base</dt><dd className="num font-semibold">{fmt(d.base)}</dd></div>
    <div><dt className="text-ink-3">IVA</dt><dd className="num font-semibold">{fmt(d.iva)}</dd></div>
    <div><dt className="text-ink-3">{total}</dt><dd className="num font-semibold">{fmt(d.total)}</dd></div>
  </dl>
);
