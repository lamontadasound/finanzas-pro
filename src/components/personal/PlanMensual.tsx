import { useMemo, useState, type CSSProperties } from 'react';
import { Btn, Dot, Field, FormGroup, Money, Pill, Widget } from '../kit';
import { NumInput } from '../contratos/campos';
import { Modal } from '../ui/Modal';
import { supabase } from '../../lib/supabase';
import { useStore } from '../../store/useStore';
import { mesAnterior, resumenMes, type CuentaPersonal, type MovPersonal } from '../../lib/personal';
import { faltanEn, type GastoFijo } from '../../lib/gastosFijos';
import { ganadoPorMes, mediaMensual, planMes, porCobrar, type Ajustes, type DatosNegocio } from '../../lib/personalPlan';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const mesCorto = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });
const dia = (f: string) => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : 'Sin fecha');

/** Cuánto puedes gastar este mes y cuándo entra el dinero, según lo que cobras en la app. */
export function PlanMensual({ fijos, cuentas, movs, ajustes, hoy, onAjustes }: { fijos: GastoFijo[]; cuentas: CuentaPersonal[]; movs: MovPersonal[]; ajustes: Ajustes; hoy: string; onAjustes: (a: Ajustes) => void }) {
  const ingresos = useStore((s) => s.ingresos), gastos = useStore((s) => s.gastos), gastosEvento = useStore((s) => s.gastosEvento), socios = useStore((s) => s.socios), movimientos = useStore((s) => s.movimientosSocios);
  const [form, setForm] = useState<{ impuestosPct?: number; ahorroPct?: number } | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [todos, setTodos] = useState(false);
  const mes = hoy.slice(0, 7);
  const { meses, m, espera } = useMemo(() => {
    const d: DatosNegocio = { ingresos, gastos, gastosEvento, socios, movimientos };
    return { meses: ganadoPorMes(d, Array.from({ length: 6 }, (_, k) => mesAnterior(mes, 5 - k))), m: mediaMensual(d, hoy), espera: porCobrar(ingresos, hoy) };
  }, [ingresos, gastos, gastosEvento, socios, movimientos, mes, hoy]);
  // Lo gastado desde una cuenta de empresa no es gasto personal.
  const gastado = useMemo(() => { const emp = new Set(cuentas.filter((c) => c.ambito === 'empresa').map((c) => c.id)); return resumenMes(movs.filter((x) => !emp.has(x.cuentaId)), mes).gastado; }, [cuentas, movs, mes]);
  // Los gastos mensuales que aún no han pasado se guardan: ese dinero ya no se puede gastar.
  const reservado = useMemo(() => { const emp = new Set(cuentas.filter((c) => c.ambito === 'empresa').map((c) => c.id)); return faltanEn(fijos.filter((f) => !f.cuentaId || !emp.has(f.cuentaId)), movs, mes).reduce((a, f) => a + f.importe, 0); }, [fijos, cuentas, movs, mes]);
  const plan = planMes(m.media, ajustes, gastado + reservado, hoy), max = Math.max(1, ...meses.map((x) => x.dj + x.realMadrid + x.montada));
  const total = espera.reduce((a, x) => a + x.importe, 0), tarde = espera.filter((x) => x.retrasado);
  const guardar = async () => {
    const a = { impuestosPct: form?.impuestosPct ?? 0, ahorroPct: form?.ahorroPct ?? 0 };
    if (a.impuestosPct < 0 || a.impuestosPct > 60 || a.ahorroPct < 0 || a.ahorroPct > 80) { setError('Impuestos, entre 0 y 60 %. Ahorro, entre 0 y 80 %.'); return; }
    setBusy(true); setError('');
    const r = await supabase.from('personal_ajustes').upsert({ impuestos_pct: a.impuestosPct, ahorro_pct: a.ahorroPct, updated_at: new Date().toISOString() });
    setBusy(false);
    if (r.error) setError('No se ha podido guardar. Vuelve a intentarlo.'); else { onAjustes(a); setForm(null); }
  };
  return <>
    <Widget className="d-6" title="Qué puedes gastar este mes" action={<Btn onClick={() => { setError(''); setForm({ ...ajustes }); }}>Cambiar</Btn>}>
      {m.meses === 0 ? <p className="text-ink-3 text-[14px]">Aún no hay cobros tuyos en la app para calcularlo.</p> : <>
        <p className={`num text-[30px] font-semibold ${plan.queda < 0 ? 'text-[#c0392b]' : ''}`}><Money value={gastado + reservado > 0 ? plan.queda : plan.gastar} /></p>
        <p className="text-[13.5px] text-ink-2">{gastado + reservado <= 0 ? 'Es tu tope al mes. Aún no has apuntado gastos este mes: apúntalos en Movimientos y te diré cuánto te queda.' : plan.queda < 0 ? 'Te has pasado de lo previsto.' : `Te queda para ${plan.dias} ${plan.dias === 1 ? 'día' : 'días'}: ${eur(plan.alDia)} al día.`}</p>
        <dl className="mt-4 space-y-2 text-[14px]">{([[`Ganas de media al mes (${m.meses} ${m.meses === 1 ? 'mes' : 'meses'}, sin IVA)`, m.media, '#2f6fd0'], [`Aparta para impuestos · ${ajustes.impuestosPct} %`, -plan.impuestos, '#d99a00'], [`Aparta para ahorro · ${ajustes.ahorroPct} %`, -plan.ahorro, '#1f9d55'], ['Para gastar al mes', plan.gastar, '#7a4fd0'], ['Ya has gastado', gastado ? -gastado : 0, '#e0483d'], ...(reservado ? [['Gastos mensuales que faltan por pasar', -reservado, '#46474d'] as const] : [])] as const).map(([k, v, c]) =>
          <div key={k} className="flex justify-between gap-3"><dt className="flex items-center gap-2"><Dot color={c} />{k}</dt><dd className="num whitespace-nowrap">{eur(v)}</dd></div>)}</dl>
        <p className="text-[12px] text-ink-3 mt-4">El porcentaje de impuestos es orientativo: pídele el tuyo a la gestoría. «Ya has gastado» sale de tus Movimientos.</p></>}
    </Widget>
    <Widget className="d-6" title="Lo que te ha entrado">
      <div className="space-y-3">{meses.map((x) => { const t = x.dj + x.realMadrid + x.montada; return <div key={x.mes} className="text-[14px]"><div className="flex justify-between"><span className="first-letter:uppercase">{mesCorto(x.mes)}</span><span className="num">{eur(t)}{x.gastos > 0 && <small className="text-ink-3"> · gastos {eur(x.gastos)}</small>}</span></div>
        <div className="flex h-2 rounded-full bg-black/[.06] mt-1 overflow-hidden">{([[x.dj, '#7a4fd0'], [x.realMadrid, '#2f6fd0'], [x.montada, '#d99a00']] as const).map(([v, c]) => <div key={c} style={{ width: `${(Math.max(0, v) / max) * 100}%`, background: c } as CSSProperties} />)}</div></div>; })}</div>
      <p className="flex flex-wrap gap-4 text-[12.5px] text-ink-2 mt-4"><span className="flex items-center gap-1.5"><Dot color="#7a4fd0" />DJ</span><span className="flex items-center gap-1.5"><Dot color="#2f6fd0" />Real Madrid</span><span className="flex items-center gap-1.5"><Dot color="#d99a00" />La Montada</span></p>
      <p className="text-[12px] text-ink-3 mt-2">Por el día en que se cobró y sin IVA. De La Montada, solo lo que has cobrado tú.</p>
    </Widget>
    <Widget title={`Lo que te falta por cobrar · ${eur(total)}`}>
      {tarde.length > 0 && <p className="text-[13.5px] mb-3"><Pill tone="warning">Retrasado</Pill> {eur(tarde.reduce((a, x) => a + x.importe, 0))} ya tenían que haber entrado.</p>}
      {!espera.length ? <p className="text-ink-3 text-[14px]">No tienes nada pendiente en DJ ni en Real Madrid.</p> : (todos ? espera : espera.slice(0, 8)).map((x) => <div key={x.id} className="list-row"><span className="list-main"><b className="font-medium">{x.cliente}</b><small>{dia(x.fecha)}{x.retrasado ? ' · retrasado' : ''}</small></span><span className="num font-semibold">{eur(x.importe)}</span></div>)}
      {espera.length > 8 && <button type="button" className="text-[13.5px] underline mt-3" onClick={() => setTodos(!todos)}>{todos ? 'Ver menos' : `Ver los ${espera.length}`}</button>}
      <p className="text-[12px] text-ink-3 mt-3">Con IVA, y por la fecha de cobro prevista o, si no hay, la del evento.</p>
    </Widget>
    <Modal isOpen={!!form} onClose={() => !busy && setForm(null)} title="Tu reparto del mes" size="sm">{form && <form onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
      {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
      <FormGroup><Field label="Para impuestos (%)" wide hint="Primero se aparta esto"><NumInput cero value={form.impuestosPct} step="1" onChange={(v) => setForm({ ...form, impuestosPct: v })} /></Field><Field label="Para ahorro (%)" wide hint="De lo que queda después de impuestos"><NumInput cero value={form.ahorroPct} step="1" onChange={(v) => setForm({ ...form, ahorroPct: v })} /></Field></FormGroup>
      <div className="sheet-actions"><Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn></div></form>}</Modal>
  </>;
}
