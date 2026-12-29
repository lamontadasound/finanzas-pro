import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Btn, Chips, Dot, Field, FormGroup, Money, Widget } from '../kit';
import { GlowCard } from '../kit/dash';
import { NumInput } from '../contratos/campos';
import { Modal } from '../ui/Modal';
import { supabase } from '../../lib/supabase';
import { useStore } from '../../store/useStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { CATEGORIAS_EMPRESA, CATEGORIAS_GASTO, type CuentaPersonal, type MovPersonal } from '../../lib/personal';
import { mediaMensual } from '../../lib/personalPlan';
import { CADA, alMes, faltanEn, siguiente, totalAlMes, type GastoFijo } from '../../lib/gastosFijos';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const dia = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const cuando = (f: string, hoy: string) => (f < hoy ? `Sin apuntar el ${dia(f)}` : `Próximo ${dia(f)}`);
interface Form { id?: string; nombre: string; importe: number | undefined; cadaMeses: number; cobro: string; categoria: string; cuentaId: string }

/** Lo que pagas cada mes sí o sí. `onPagar` abre el movimiento ya relleno. */
export function GastosMensuales({ fijos, cuentas, pagos, movs, hoy, negocio, onCambio, onPagar }: { fijos: GastoFijo[]; cuentas: CuentaPersonal[]; pagos: CuentaPersonal[]; movs: MovPersonal[]; hoy: string; negocio: boolean; onCambio: () => Promise<void>; onPagar: (f: GastoFijo) => void }) {
  const confirm = useConfirmStore((s) => s.show);
  const [form, setForm] = useState<Form | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const ingresos = useStore((s) => s.ingresos), gastos = useStore((s) => s.gastos), gastosEvento = useStore((s) => s.gastosEvento), socios = useStore((s) => s.socios), movimientos = useStore((s) => s.movimientosSocios);
  const media = useMemo(() => (negocio ? mediaMensual({ ingresos, gastos, gastosEvento, socios, movimientos }, hoy).media : 0), [negocio, ingresos, gastos, gastosEvento, socios, movimientos, hoy]);
  const mes = hoy.slice(0, 7), total = totalAlMes(fijos), faltan = faltanEn(fijos, movs, mes).sort((a, b) => siguiente(a, movs, hoy).localeCompare(siguiente(b, movs, hoy))), queda = faltan.reduce((a, f) => a + f.importe, 0);
  const deEmpresa = (id?: string) => cuentas.find((c) => c.id === id)?.ambito === 'empresa';
  const grupos = [{ t: 'Personales', xs: fijos.filter((f) => !deEmpresa(f.cuentaId)) }, { t: 'De empresa', xs: fijos.filter((f) => deEmpresa(f.cuentaId)) }].filter((g) => g.xs.length);
  const cats = (id: string, actual = '') => { const xs = deEmpresa(id) ? CATEGORIAS_EMPRESA : CATEGORIAS_GASTO; return actual && !xs.includes(actual) ? [...xs, actual] : xs; };
  const abrir = (f?: GastoFijo) => { setError(''); setForm(f ? { ...f, cuentaId: f.cuentaId ?? '' } : { nombre: '', importe: undefined, cadaMeses: 1, cobro: hoy, categoria: '', cuentaId: pagos[0]?.id ?? '' }); };
  const hacer = async (f: () => PromiseLike<{ error: unknown }>) => { setBusy(true); setError(''); const r = await f(); if (r.error) setError('No se ha podido guardar. Vuelve a intentarlo.'); else { setForm(null); await onCambio(); } setBusy(false); };
  const guardar = () => {
    if (!form) return;
    if (!form.nombre.trim()) { setError('Escribe qué gasto es.'); return; }
    if (!form.importe || form.importe <= 0) { setError('Escribe cuánto pagas.'); return; }
    if (!form.cobro) { setError('Pon qué día se cobra.'); return; }
    if (!form.categoria) { setError('Elige la categoría.'); return; }
    const d = { nombre: form.nombre.trim(), importe: form.importe, cada_meses: form.cadaMeses, cobro: form.cobro, categoria: form.categoria, cuenta_id: form.cuentaId || null };
    void hacer(() => (form.id ? supabase.from('personal_gastos_fijos').update(d).eq('id', form.id) : supabase.from('personal_gastos_fijos').insert(d)));
  };
  return <>
    <div className="dash">
      <GlowCard className="d-6">
        <p className="text-[13px] opacity-70">Pagas cada mes</p>
        <p className="hero-value mt-4"><Money value={total} /></p>
        <div className="mt-auto pt-6 flex flex-wrap gap-x-8 gap-y-3 text-[13px]">
          <span><span className="opacity-60 block">Al año</span><b className="num text-[19px]"><Money value={total * 12} /></b></span>
          <span><span className="opacity-60 block">Falta por pasar este mes</span><b className="num text-[19px]"><Money value={queda} /></b></span>
          {media > 0 && <span><span className="opacity-60 block">Ganas de media al mes</span><b className="num text-[19px]"><Money value={media} /></b></span>}
        </div>
      </GlowCard>
      <Widget className="d-6" title="Este mes falta" delay={0.04}>
        {!faltan.length ? <p className="text-ink-3 text-[14px]">{fijos.length ? 'Todo lo de este mes está apuntado.' : 'Añade lo que pagas cada mes: alquiler, luz, móvil, gimnasio, seguro…'}</p> : faltan.map((f) => <div key={f.id} className="list-row"><span className="list-main"><b className="font-medium">{f.nombre}</b><small>{dia(siguiente(f, movs, hoy))} · {eur(f.importe)}</small></span><Btn onClick={() => onPagar(f)}>Pagado</Btn></div>)}
        {media > 0 && total > 0 && <p className="text-[13px] text-ink-2 mt-4">De cada 100 € que ganas, {Math.round((total / media) * 100)} € se van en esto.</p>}
      </Widget>
      <Widget title="Tus gastos mensuales" action={<Btn onClick={() => abrir()}><Plus size={15} />Añadir</Btn>} delay={0.08}>
        {!fijos.length && <p className="text-ink-3 text-[14px]">Todavía no hay ninguno.</p>}
        {grupos.map((g) => <div key={g.t} className="mb-4"><p className="flex justify-between text-[12.5px] text-ink-3 mb-1"><span>{g.t}</span><span className="num">{eur(totalAlMes(g.xs))} al mes</span></p>
          {[...g.xs].sort((a, b) => alMes(b) - alMes(a)).map((f) => <button key={f.id} type="button" className="list-row w-full text-left" onClick={() => abrir(f)}><Dot color="#e0483d" /><span className="list-main"><b className="font-medium">{f.nombre}</b><small>{f.cadaMeses > 1 ? `${CADA.find((c) => c.value === f.cadaMeses)?.label} · ` : ''}{cuando(siguiente(f, movs, hoy), hoy)} · {f.categoria}</small></span><span className="num font-semibold whitespace-nowrap">{eur(f.importe)}</span></button>)}</div>)}
        <p className="text-[12px] text-ink-3">Lo que no se paga cada mes se reparte: un seguro de 360 € al año cuenta como 30 € al mes.</p>
      </Widget>
    </div>
    <Modal isOpen={!!form} onClose={() => !busy && setForm(null)} title={form?.id ? 'Gasto mensual' : 'Nuevo gasto mensual'}>{form && <form onSubmit={(e) => { e.preventDefault(); guardar(); }}>
      {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
      <fieldset disabled={busy}><FormGroup>
        <Field label="Qué es" wide><input className="input-form" maxLength={80} placeholder="Alquiler, móvil, seguro del coche…" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></Field>
        <Field label="Cuánto pagas (€)"><NumInput value={form.importe} onChange={(v) => setForm({ ...form, importe: v })} /></Field>
        <Field label="Cada cuánto"><select className="input-form" value={form.cadaMeses} onChange={(e) => setForm({ ...form, cadaMeses: Number(e.target.value) })}>{CADA.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <Field label="Próximo cobro"><input type="date" className="input-form" value={form.cobro} onChange={(e) => setForm({ ...form, cobro: e.target.value })} /></Field>
        <Field label="Con qué lo pagas"><select className="input-form" value={form.cuentaId} onChange={(e) => setForm({ ...form, cuentaId: e.target.value, categoria: cats(e.target.value).includes(form.categoria) ? form.categoria : '' })}><option value="">Sin elegir</option>{pagos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></Field>
        <div className="field field-wide"><span className="field-label">Categoría</span><Chips label="Categoría" value={form.categoria} onChange={(categoria) => setForm({ ...form, categoria })} options={cats(form.cuentaId, form.categoria).map((c) => ({ value: c, label: c }))} /></div>
      </FormGroup></fieldset>
      <div className="sheet-actions">{form.id && <Btn type="button" size="lg" disabled={busy} onClick={() => confirm(`¿Quitar «${form.nombre}» de tus gastos mensuales? Los pagos ya apuntados se quedan.`, () => void hacer(() => supabase.from('personal_gastos_fijos').delete().eq('id', form.id!)))}>Quitar</Btn>}<Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn></div></form>}</Modal>
  </>;
}
