import { Segmented, Widget, Dot } from './index';
import { SUBLINEAS, type FiltroSublinea, type ResultadoSublinea } from '../../lib/sublineas';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' } as Intl.NumberFormatOptions);

export const OPCIONES_SUBLINEA = [{ value: 'todas' as FiltroSublinea, label: 'Todas' }, ...SUBLINEAS.map((s) => ({ value: s.id as FiltroSublinea, label: s.label }))];

/** Selector Todas / Principal / Casino / Instalaciones. */
export const FiltroSublineas = ({ value, onChange, sinTodas }: { sinTodas?: boolean; value: FiltroSublinea; onChange: (v: FiltroSublinea) => void }) => (
  <Segmented id="filtro-sublinea" value={value} onChange={onChange} options={sinTodas ? OPCIONES_SUBLINEA.slice(1) : OPCIONES_SUBLINEA} />
);

/** Tabla de ingresos, gastos y beneficio de cada sublínea. */
export const DesgloseSublineas = ({ filas, className, delay, marcada }: { filas: ResultadoSublinea[]; className?: string; delay?: number; marcada?: FiltroSublinea }) => (
  <Widget className={className} title="Por sublínea" delay={delay}>
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13.5px] min-w-[420px]">
        <thead><tr className="text-ink-3 text-left"><th className="font-normal py-1.5 px-1">Sublínea</th><th className="font-normal text-right px-1">Ingresos sin IVA</th><th className="font-normal text-right px-1">Gastos</th><th className="font-normal text-right px-1">Beneficio</th></tr></thead>
        <tbody>
          {filas.map((s) => (
            <tr key={s.id} className={`border-t border-black/5 ${marcada && marcada !== 'todas' && marcada !== s.id ? 'opacity-45' : ''}`}>
              <td className="py-2 px-1"><span className="flex items-center gap-2"><Dot color={s.color} />{s.label}<small className="text-ink-3">{s.eventos} ev.</small></span></td>
              <td className="num text-right px-1">{eur(s.ingresos)}</td>
              <td className="num text-right px-1" title={`Eventos ${eur(s.costeEventos)} · generales repartidos ${eur(s.generales)}`}>{eur(s.gastos)}</td>
              <td className={`num text-right px-1 font-semibold ${s.beneficio < 0 ? 'text-[#c0392b]' : ''}`}>{eur(s.beneficio)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <p className="text-[12px] text-ink-3 mt-3">Los gastos generales se reparten entre sublíneas según sus ingresos sin IVA.</p>
  </Widget>
);
