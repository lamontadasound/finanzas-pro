import { Link } from 'react-router-dom';
import { Widget } from '../kit';
import { soundTrimestres, type OpcionesCapital } from '../../lib/resultados';
import type { Equipo, Factura, Gasto, GastoEvento, Ingreso } from '../../types';

const eur = (n: number) => (Number.isFinite(n) ? n : 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);

/** Resultados por trimestre y modelo 303 (IVA repercutido − soportado), con los gastos sin desglose de IVA para corregir. */
export function TrimestresSound({ ingresos, gastos, gastosEvento, facturas, year, cap, equipo = [] }: { ingresos: Ingreso[]; gastos: Gasto[]; gastosEvento: GastoEvento[]; facturas: Factura[]; year: string; cap: OpcionesCapital; equipo?: Equipo[] }) {
  const y = year === 'todos' ? new Date().getFullYear() : Number(year);
  const ts = soundTrimestres(ingresos, gastos, gastosEvento, facturas, y, cap, equipo);
  const sinDesglose = ts.flatMap((t) => t.sinDesglose.map((g) => ({ g, t: t.etiqueta })));
  const nombreEvento = (id: string) => ingresos.find((i) => i.id === id)?.concepto ?? '';
  const total = (k: 'ingresosSinIva' | 'gastosSinIva' | 'resultado' | 'repercutido' | 'soportado' | 'aPagar') => ts.reduce((a, t) => a + t[k], 0);
  return (
    <div className="space-y-4">
      {year === 'todos' && <p className="text-sm text-ink-3">Mostrando {y}: elige un año arriba para ver otro.</p>}
      <Widget title={`Por trimestre · ${y}`}>
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-[13.5px] min-w-[720px]">
            <thead><tr className="text-ink-3 text-left">
              <th className="font-normal py-1.5 px-1">Trimestre</th><th className="font-normal text-right px-1">Ingresos sin IVA</th><th className="font-normal text-right px-1">Gastos sin IVA</th><th className="font-normal text-right px-1">Resultado</th>
              <th className="font-normal text-right px-1">IVA repercutido</th><th className="font-normal text-right px-1">IVA soportado</th><th className="font-normal text-right px-1">303: a pagar / compensar</th>
            </tr></thead>
            <tbody>
              {ts.map((t) => (
                <tr key={t.q} className="border-t border-black/5">
                  <td className="py-2 px-1 font-medium">{t.etiqueta}{t.sinDesglose.length > 0 && <small className="block text-[#a15c00]">{t.sinDesglose.length} gastos sin desglose</small>}</td>
                  <td className="num text-right px-1">{eur(t.ingresosSinIva)}</td>
                  <td className="num text-right px-1">{eur(t.gastosSinIva)}</td>
                  <td className={`num text-right px-1 font-semibold ${t.resultado < 0 ? 'text-[#c0392b]' : ''}`}>{eur(t.resultado)}</td>
                  <td className="num text-right px-1">{eur(t.repercutido)}<small className="block text-ink-3">{t.facturas} facturas</small></td>
                  <td className="num text-right px-1">{eur(t.soportado)}{t.ivaInversiones > 0 && <small className="block text-ink-3">{eur(t.ivaInversiones)} de Inversiones</small>}</td>
                  <td className={`num text-right px-1 font-semibold ${t.aPagar < 0 ? 'text-[#1f7a4d]' : ''}`}>{eur(t.aPagar)}<small className="block font-normal text-ink-3">{t.aPagar < 0 ? 'a compensar' : 'a pagar'}</small></td>
                </tr>
              ))}
              <tr className="border-t-2 border-black/10 font-semibold">
                <td className="py-2 px-1">Año</td>
                {(['ingresosSinIva', 'gastosSinIva', 'resultado', 'repercutido', 'soportado', 'aPagar'] as const).map((k) => <td key={k} className="num text-right px-1">{eur(total(k))}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[12px] text-ink-3 mt-3">IVA repercutido: el de las facturas emitidas en cada trimestre (fecha de emisión), incluidas las de aportaciones de capital. Resultado: gastos de evento en la fecha de su evento (como Reparto y Panel). IVA soportado: el de los gastos generales deducibles, los gastos de evento con fecha del trimestre y las compras de Inversiones (por su fecha de compra); los «Sin IVA» y los que no tienen desglose no suman. Es una estimación para preparar el 303: la declaración la hace la gestoría.</p>
      </Widget>

      <Widget title={`Gastos sin desglose de IVA · ${sinDesglose.length}`}>
        {sinDesglose.length === 0 ? <p className="text-[14px] text-ink-3">Todos los gastos de {y} tienen su IVA indicado.</p> : <>
          <p className="text-[13px] text-ink-3 mb-2">Su IVA no se puede descontar hasta que indiques la base y el IVA (o «Sin IVA» si se pagó sin factura). Pulsa uno para corregirlo.</p>
          <div className="max-h-[420px] overflow-y-auto">
            {sinDesglose.map(({ g, t }) => (
              <Link key={g.id} to={`/lineas/montada-sound/gastos-eventos?abrir=${encodeURIComponent(g.id)}`} className="list-row hover:bg-black/[.03]">
                <span className="list-main"><b>{g.concepto}</b><small>{g.fecha} · {t} · {nombreEvento(g.ingresoId)}</small></span>
                <span className="num text-[13.5px]">{eur(g.importe)}</span>
                <span className="text-[12.5px] text-ink-3">Corregir →</span>
              </Link>
            ))}
          </div>
        </>}
      </Widget>
    </div>
  );
}
