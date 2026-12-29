import { DotMoney } from '../../components/kit/DotMoney';
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Btn, Dot, Field, FormGroup, Money, PageHeader, Pill, Segmented, Widget } from '../../components/kit';
import { GlowCard } from '../../components/kit/dash';
import { DateGlyph } from '../../components/ingresos/IngresosViews';
import { NumInput } from '../../components/contratos/campos';
import { Modal } from '../../components/ui/Modal';
import { supabase } from '../../lib/supabase';
import { PlanMensual } from '../../components/personal/PlanMensual';
import { AJUSTES_INICIALES, type Ajustes } from '../../lib/personalPlan';
import { useAuthStore } from '../../store/useAuthStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { CATEGORIAS_GASTO, CATEGORIAS_INGRESO, COLOR_TIPO, TIPOS_CUENTA, consejosPersonales, ganancia, mapCuentaP, mapMovP, mesAnterior, patrimonio, resumenMes, type Ambito, type CuentaPersonal, type MovPersonal, type TipoCuenta, type TipoMovP } from '../../lib/personal';

const hoyISO = () => new Date().toLocaleDateString('en-CA');
const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const nombreMes = (mes: string) => { const [y, m] = mes.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }); };
const TONO = { bien: ['positive', 'Bien'], ojo: ['warning', 'Ojo'], info: ['info', 'Nota'] } as const;

interface FormCuenta { id?: string; nombre: string; tipo: TipoCuenta; saldo: number | undefined; antes?: number; ambito: Ambito; aportado?: number; rendimientoDia?: number; participaciones?: number }
interface FormMov { id?: string; tipo: TipoMovP; cuentaId: string; destinoId: string; fecha: string; importe: number | undefined; categoria: string; concepto: string; fijo: boolean }

/** Finanzas personales: patrimonio, movimientos y consejos. Cada persona ve solo lo suyo. */
export function PersonalPage() {
  const confirm = useConfirmStore((s) => s.show);
  const [cuentas, setCuentas] = useState<CuentaPersonal[]>([]);
  const [movs, setMovs] = useState<MovPersonal[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [errorForm, setErrorForm] = useState('');
  const [busy, setBusy] = useState(false);
  const [vista, setVista] = useState<'patrimonio' | 'movimientos'>('patrimonio');
  const [mes, setMes] = useState(() => hoyISO().slice(0, 7));
  const [fc, setFc] = useState<FormCuenta | null>(null);
  const [fm, setFm] = useState<FormMov | null>(null);
  const [ver, setVer] = useState<'todo' | Ambito>('todo');
  const [ajustes, setAjustes] = useState<Ajustes>(AJUSTES_INICIALES);
  const perfil = useAuthStore((s) => s.profile), yo = perfil?.nombre?.trim().split(/\s+/)[0] || 'Yo';
  const hoy = hoyISO();

  const cargar = useCallback(async () => {
    const c = await supabase.from('personal_cuentas').select('*').order('created_at');
    // Supabase devuelve como mucho 1000 filas por petición: se piden por tramos.
    const filas: Record<string, unknown>[] = [];
    let err = c.error;
    for (let desde = 0; !err; desde += 1000) {
      const r = await supabase.from('personal_movimientos').select('*').order('fecha', { ascending: false }).order('id').range(desde, desde + 999);
      err = r.error; filas.push(...(r.data ?? []));
      if ((r.data ?? []).length < 1000) break;
    }
    const a = await supabase.from('personal_ajustes').select('impuestos_pct, ahorro_pct').maybeSingle();
    if (a.data) setAjustes({ impuestosPct: Number(a.data.impuestos_pct), ahorroPct: Number(a.data.ahorro_pct) });
    if (err) setError('No se han podido cargar tus finanzas. Vuelve a intentarlo.');
    else { setError(''); setCuentas((c.data ?? []).map(mapCuentaP)); setMovs(filas.map(mapMovP).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn.localeCompare(a.creadoEn))); }
    setCargando(false);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);

  const p = useMemo(() => patrimonio(ver === 'todo' ? cuentas : cuentas.filter((c) => (c.ambito ?? 'personal') === ver), movs, hoy), [cuentas, movs, hoy, ver]);
  const partes = useMemo(() => (['personal', 'empresa'] as const).map((a) => ({ a, neto: patrimonio(cuentas.filter((c) => (c.ambito ?? 'personal') === a), movs, hoy).neto })), [cuentas, movs, hoy]);
  const grupos = (['personal', 'empresa'] as const).map((a) => ({ a, filas: p.filas.filter((f) => (f.cuenta.ambito ?? 'personal') === a) })).filter((g) => g.filas.length);
  const etiqueta = (a: Ambito) => `${yo} ${a}`;
  const r = useMemo(() => resumenMes(movs, mes), [movs, mes]);
  const cs = useMemo(() => consejosPersonales(cuentas, movs, hoy), [cuentas, movs, hoy]);
  const delMes = movs.filter((m) => m.fecha.startsWith(mes));
  const nombre = (id?: string) => cuentas.find((c) => c.id === id)?.nombre ?? '';

  const nuevoMov = () => { setErrorForm(''); setFm({ tipo: 'gasto', cuentaId: cuentas.find((c) => c.tipo !== 'deuda')?.id ?? '', destinoId: '', fecha: hoy, importe: undefined, categoria: 'Comida', concepto: '', fijo: false }); };
  const editarMov = (m: MovPersonal) => { setErrorForm(''); setFm({ id: m.id, tipo: m.tipo, cuentaId: m.cuentaId, destinoId: m.destinoId ?? '', fecha: m.fecha, importe: m.importe, categoria: m.categoria, concepto: m.concepto, fijo: m.fijo }); };
  const guardar = async (f: () => PromiseLike<{ error: { message: string; code?: string } | null }>) => {
    setBusy(true); setErrorForm('');
    const { error: e } = await f();
    if (e) setErrorForm(e.code === '23503' ? 'Esta cuenta tiene movimientos. Borra antes sus movimientos.' : 'No se ha podido guardar. Vuelve a intentarlo.');
    else { setFc(null); setFm(null); await cargar(); }
    setBusy(false);
  };
  const guardarCuenta = () => {
    if (!fc) return;
    if (!fc.nombre.trim()) { setErrorForm('Ponle un nombre.'); return; }
    if (fc.saldo === undefined) { setErrorForm('Escribe cuánto hay hoy.'); return; }
    const inv = fc.tipo === 'inversion';
    const base = { nombre: fc.nombre.trim(), tipo: fc.tipo, ambito: fc.ambito, aportado: inv ? fc.aportado ?? null : null, participaciones: inv ? fc.participaciones ?? null : null, rendimiento_dia: inv || fc.tipo === 'ahorro' ? fc.rendimientoDia ?? null : null };
    // El saldo solo se vuelve a fijar si cambia: lo apuntado antes deja de sumar desde ese momento.
    const datos = fc.id && fc.saldo === fc.antes ? base : { ...base, saldo: fc.saldo, saldo_fecha: hoy, saldo_en: new Date().toISOString() };
    void guardar(() => (fc.id ? supabase.from('personal_cuentas').update(datos).eq('id', fc.id) : supabase.from('personal_cuentas').insert(datos)));
  };
  const guardarMov = () => {
    if (!fm) return;
    if (!fm.cuentaId) { setErrorForm('Elige la cuenta.'); return; }
    if (!fm.importe || fm.importe <= 0) { setErrorForm('Escribe el importe.'); return; }
    if (!fm.fecha) { setErrorForm('Pon la fecha.'); return; }
    if (fm.tipo === 'traspaso' && (!fm.destinoId || fm.destinoId === fm.cuentaId)) { setErrorForm('Elige a qué otra cuenta va el dinero.'); return; }
    const datos = { tipo: fm.tipo, cuenta_id: fm.cuentaId, destino_id: fm.tipo === 'traspaso' ? fm.destinoId : null, fecha: fm.fecha, importe: fm.importe, categoria: fm.tipo === 'traspaso' ? 'Traspaso' : fm.categoria, concepto: fm.concepto.trim(), fijo: fm.tipo === 'gasto' && fm.fijo };
    void guardar(() => (fm.id ? supabase.from('personal_movimientos').update(datos).eq('id', fm.id) : supabase.from('personal_movimientos').insert(datos)));
  };
  const cambiarTipo = (tipo: TipoMovP) => fm && setFm({ ...fm, tipo, categoria: tipo === 'ingreso' ? CATEGORIAS_INGRESO[0] : CATEGORIAS_GASTO[1] });
  const alerta = errorForm && <div role="alert" className="banner banner-danger mb-3">{errorForm}</div>;

  return (
    <div>
      <PageHeader title="Mis finanzas">
        <Segmented id="personal-vista" value={vista} onChange={setVista} options={[{ value: 'patrimonio' as const, label: 'Patrimonio' }, { value: 'movimientos' as const, label: 'Movimientos' }]} />
        {cuentas.length > 0 && <Btn variant="primary" onClick={nuevoMov}><Plus size={16} strokeWidth={2.4} />Movimiento</Btn>}
      </PageHeader>
      <p className="text-[13px] text-ink-3 -mt-2 mb-4">Solo lo ves tú. El resto del equipo tiene el suyo y no puede abrir este.</p>
      {error && <div role="alert" className="banner banner-danger mb-4">{error}<button className="ml-auto underline" onClick={() => void cargar()}>Reintentar</button></div>}

      {cargando ? <p className="text-ink-3 text-[14px]">Cargando…</p> : vista === 'patrimonio' ? (
        <div className="dash-wrap">
          <div className="mb-4"><Segmented id="personal-ambito" value={ver} onChange={setVer} options={[{ value: 'todo' as const, label: 'Todo' }, { value: 'personal' as const, label: etiqueta('personal') }, { value: 'empresa' as const, label: etiqueta('empresa') }]} /></div>
          <div className="dash">
          <GlowCard className="d-6">
            <p className="text-[13px] opacity-70">{ver === 'todo' ? 'Tu patrimonio' : `Patrimonio · ${etiqueta(ver)}`}</p>
            <p className="hero-value mt-4"><DotMoney value={p.neto} /></p>
            <div className="mt-auto pt-6 flex flex-wrap gap-x-8 gap-y-3 text-[13px]">
              {ver === 'todo' && partes.map((x) => <span key={x.a}><span className="opacity-60 block">{etiqueta(x.a)}</span><b className="num text-[19px]"><Money value={x.neto} /></b></span>)}
              <span><span className="opacity-60 block">Tienes</span><b className="num text-[19px]"><Money value={p.tengo} /></b></span>
              <span><span className="opacity-60 block">Debes</span><b className="num text-[19px]"><Money value={p.debo} /></b></span>
              <span><span className="opacity-60 block">Disponible ya</span><b className="num text-[19px]"><Money value={p.disponible} /></b></span>
            </div>
          </GlowCard>
          <Widget className="d-6" title="Qué conviene mirar" delay={0.04}>
            <ul className="space-y-3">{cs.map((x) => <li key={x.titulo} className="flex gap-3 items-start text-[14px]"><Pill tone={TONO[x.tono][0]}>{TONO[x.tono][1]}</Pill><span><b className="block">{x.titulo}</b><span className="text-ink-2">{x.texto}</span></span></li>)}</ul>
            <p className="text-[12px] text-ink-3 mt-4">Sale de lo que apuntas aquí. No es asesoramiento financiero ni recomienda inversiones.</p>
          </Widget>
          <Widget title="Dónde está el dinero" delay={0.08} action={<Btn onClick={() => { setErrorForm(''); setFc({ nombre: '', tipo: 'banco', saldo: undefined, ambito: ver === 'empresa' ? 'empresa' : 'personal' }); }}><Plus size={15} strokeWidth={2.4} />Cuenta</Btn>}>
            {p.filas.length === 0 ? <p className="text-ink-3 text-[14px]">Añade tu primera cuenta: un banco, el papel que tengas en casa, una inversión, el coche o un préstamo.</p>
              : grupos.map((g) => <div key={g.a} className="mb-5 last:mb-0"><p className="flex justify-between text-[13.5px] font-semibold mb-2"><span>{etiqueta(g.a)}</span><span className="num">{eur(partes.find((x) => x.a === g.a)!.neto)}</span></p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{g.filas.map((f) => { const gan = ganancia(f.cuenta, f.saldo); return (
                <button key={f.cuenta.id} type="button" className="text-left rounded-2xl p-4 press" style={{ background: `color-mix(in srgb, ${COLOR_TIPO[f.cuenta.tipo]} 14%, #fff)` } as CSSProperties}
                  onClick={() => { setErrorForm(''); setFc({ id: f.cuenta.id, nombre: f.cuenta.nombre, tipo: f.cuenta.tipo, saldo: f.saldo, antes: f.saldo, ambito: f.cuenta.ambito ?? 'personal', aportado: f.cuenta.aportado, rendimientoDia: f.cuenta.rendimientoDia, participaciones: f.cuenta.participaciones }); }}>
                  <span className="flex items-center gap-2 text-[12.5px] text-ink-2"><Dot color={COLOR_TIPO[f.cuenta.tipo]} />{TIPOS_CUENTA[f.cuenta.tipo]}</span>
                  <b className="block mt-1 text-[15px]">{f.cuenta.nombre}</b>
                  <span className="num block text-[20px] font-semibold mt-1">{f.cuenta.tipo === 'deuda' && f.saldo > 0 ? '−' : ''}{eur(f.saldo)}</span>
                  {gan && <span className={`num block text-[13px] ${gan.euros < 0 ? 'text-[#c0392b]' : 'text-[#1f7a4d]'}`}>{gan.euros < 0 ? '−' : '+'}{eur(Math.abs(gan.euros))} · {gan.pct.toLocaleString('es-ES')} %</span>}
                  {f.cuenta.participaciones ? <span className="block text-[12.5px] text-ink-3">{f.cuenta.participaciones.toLocaleString('es-ES', { maximumFractionDigits: 8 })} participaciones</span> : null}
                  {f.cuenta.rendimientoDia ? <span className="num block text-[13px] text-[#1f7a4d]">+{eur(f.cuenta.rendimientoDia)} al día</span> : null}
                </button>); })}</div></div>)}
          </Widget>
          {perfil?.rol === 'admin' && <PlanMensual cuentas={cuentas} movs={movs} ajustes={ajustes} hoy={hoy} onAjustes={setAjustes} />}
        </div></div>
      ) : (
        <div className="dash-wrap">
          <div className="flex items-center gap-2 mb-4">
            <Btn aria-label="Mes anterior" onClick={() => setMes(mesAnterior(mes))}><ChevronLeft size={16} /></Btn>
            <b className="text-[16px] first-letter:uppercase inline-block min-w-[150px] text-center">{nombreMes(mes)}</b>
            <Btn aria-label="Mes siguiente" onClick={() => setMes(mesAnterior(mes, -1))}><ChevronRight size={16} /></Btn>
          </div>
          <div className="dash">
            {([['Ha entrado', r.ingresado, '#1f9d55'], ['Has gastado', r.gastado, '#e0483d'], ['Te queda', r.ahorro, '#2f6fd0'], ['Gastos fijos', r.fijos, '#d99a00']] as const).map(([k, v, c]) => (
              <Widget key={k} className="d-color" style={{ '--c': c } as CSSProperties}><p className="flex items-center gap-2 text-[13.5px] font-semibold"><Dot color={c} />{k}</p><p className="num text-[26px] font-semibold mt-1"><Money value={v} /></p></Widget>))}
            <Widget className="d-4" title="En qué se va">
              {r.categorias.length === 0 ? <p className="text-ink-3 text-[14px]">Sin gastos este mes.</p> : r.categorias.map((c) => (
                <div key={c.nombre} className="mb-3 text-[14px]"><div className="flex justify-between"><span>{c.nombre}</span><span className="num">{eur(c.importe)}</span></div>
                  <div className="h-2 rounded-full bg-black/[.06] mt-1"><div className="h-2 rounded-full bg-[#e0483d]" style={{ width: `${Math.max(2, (c.importe / r.categorias[0].importe) * 100)}%` }} /></div></div>))}
            </Widget>
            <Widget className="d-8" title={`Movimientos · ${delMes.length}`}>
              {delMes.length === 0 ? <p className="text-ink-3 text-[14px]">{cuentas.length ? 'Sin movimientos este mes.' : 'Añade antes una cuenta en Patrimonio.'}</p> : delMes.map((m) => (
                <button key={m.id} type="button" className="activity-row w-full text-left" onClick={() => editarMov(m)}>
                  <DateGlyph date={m.fecha} />
                  <span className="list-main"><b>{m.concepto || m.categoria}</b><small>{m.tipo === 'traspaso' ? `${nombre(m.cuentaId)} → ${nombre(m.destinoId)}` : `${m.categoria} · ${nombre(m.cuentaId)}`}{m.fijo ? ' · fijo' : ''}{m.fecha > hoy ? ' · aún no ha llegado' : ''}</small></span>
                  <span className={`num font-semibold text-[14.5px] ${m.tipo === 'ingreso' ? 'text-[#1f7a4d]' : ''}`}>{m.tipo === 'ingreso' ? '+' : m.tipo === 'gasto' ? '−' : ''}{eur(m.importe)}</span>
                </button>))}
            </Widget>
          </div>
        </div>
      )}

      <Modal isOpen={!!fc} onClose={() => !busy && setFc(null)} title={fc?.id ? 'Editar cuenta' : 'Nueva cuenta'} size="sm">
        {fc && <form onSubmit={(e) => { e.preventDefault(); guardarCuenta(); }}>{alerta}<fieldset disabled={busy}><FormGroup>
          <Field label="Nombre" wide><input className="input-form" maxLength={80} placeholder="Revolut, papel en casa, coche…" value={fc.nombre} onChange={(e) => setFc({ ...fc, nombre: e.target.value })} /></Field>
          <Field label="Qué es" wide><select className="input-form" value={fc.tipo} onChange={(e) => setFc({ ...fc, tipo: e.target.value as TipoCuenta })}>{Object.entries(TIPOS_CUENTA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <div className="field field-wide"><span className="field-label">De quién es</span><Segmented id="personal-de" value={fc.ambito} onChange={(ambito) => setFc({ ...fc, ambito })} options={[{ value: 'personal' as const, label: etiqueta('personal') }, { value: 'empresa' as const, label: etiqueta('empresa') }]} /></div>
          <Field label={fc.tipo === 'deuda' ? 'Lo que debes hoy (€)' : fc.tipo === 'bien' || fc.tipo === 'inversion' ? 'Lo que vale hoy (€)' : 'Lo que hay hoy (€)'} wide hint={fc.id ? 'Si lo cambias, se cuenta desde este momento.' : undefined}><NumInput min="-10000000" cero value={fc.saldo} onChange={(v) => setFc({ ...fc, saldo: v })} /></Field>
          {fc.tipo === 'inversion' && <><Field label="Lo que has metido (€)"><NumInput value={fc.aportado} onChange={(v) => setFc({ ...fc, aportado: v })} /></Field><Field label="Participaciones"><NumInput step="any" value={fc.participaciones} onChange={(v) => setFc({ ...fc, participaciones: v })} /></Field></>}
          {(fc.tipo === 'inversion' || fc.tipo === 'ahorro') && <Field label="Te da al día (€, si lo sabes)" wide><NumInput value={fc.rendimientoDia} onChange={(v) => setFc({ ...fc, rendimientoDia: v })} /></Field>}
        </FormGroup></fieldset>
          <div className="sheet-actions">
            {fc.id && <Btn type="button" variant="danger" size="lg" disabled={busy} onClick={() => confirm(`¿Borrar «${fc.nombre}»? No se puede deshacer.`, () => { void guardar(() => supabase.from('personal_cuentas').delete().eq('id', fc.id!)); })}>Borrar</Btn>}
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn>
          </div></form>}
      </Modal>

      <Modal isOpen={!!fm} onClose={() => !busy && setFm(null)} title={fm?.id ? 'Editar movimiento' : 'Nuevo movimiento'} size="md">
        {fm && <form onSubmit={(e) => { e.preventDefault(); guardarMov(); }}>{alerta}
          <div className="mb-4"><Segmented id="personal-tipo" value={fm.tipo} onChange={cambiarTipo} options={[{ value: 'gasto' as const, label: 'Gasto' }, { value: 'ingreso' as const, label: 'Ingreso' }, { value: 'traspaso' as const, label: 'Entre cuentas' }]} /></div>
          <fieldset disabled={busy}><FormGroup>
            <Field label="Importe (€)"><NumInput value={fm.importe} onChange={(v) => setFm({ ...fm, importe: v })} /></Field>
            <Field label="Fecha"><input type="date" className="input-form" value={fm.fecha} onChange={(e) => setFm({ ...fm, fecha: e.target.value })} /></Field>
            <Field label={fm.tipo === 'ingreso' ? 'Entra en' : 'Sale de'}><select className="input-form" value={fm.cuentaId} onChange={(e) => setFm({ ...fm, cuentaId: e.target.value })}><option value="">Elegir…</option>{cuentas.filter((c) => c.tipo !== 'deuda' || c.id === fm.cuentaId).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></Field>
            {fm.tipo === 'traspaso' ? <Field label="Va a" hint="También sirve para pagar una deuda"><select className="input-form" value={fm.destinoId} onChange={(e) => setFm({ ...fm, destinoId: e.target.value })}><option value="">Elegir…</option>{cuentas.filter((c) => c.id !== fm.cuentaId).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></Field>
              : <Field label="Categoría"><select className="input-form" value={fm.categoria} onChange={(e) => setFm({ ...fm, categoria: e.target.value })}>{(fm.tipo === 'gasto' ? CATEGORIAS_GASTO : CATEGORIAS_INGRESO).map((c) => <option key={c}>{c}</option>)}</select></Field>}
            <Field label="Concepto (opcional)" wide><input className="input-form" maxLength={200} value={fm.concepto} onChange={(e) => setFm({ ...fm, concepto: e.target.value })} /></Field>
          </FormGroup>
          {fm.tipo === 'gasto' && <label className="flex items-center gap-2 text-[14px] mt-3"><input type="checkbox" checked={fm.fijo} onChange={(e) => setFm({ ...fm, fijo: e.target.checked })} />Es un gasto fijo de cada mes</label>}</fieldset>
          <div className="sheet-actions">
            {fm.id && <Btn type="button" variant="danger" size="lg" disabled={busy} onClick={() => confirm('¿Borrar este movimiento? No se puede deshacer.', () => { void guardar(() => supabase.from('personal_movimientos').delete().eq('id', fm.id!)); })}>Borrar</Btn>}
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn>
          </div></form>}
      </Modal>
    </div>
  );
}
