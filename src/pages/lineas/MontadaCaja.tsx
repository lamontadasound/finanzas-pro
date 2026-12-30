import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Widget, Money, Btn, Field, FormGroup, Pill } from '../../components/kit';
import { CajaSwitch } from '../../components/kit/CajaSwitch';
import { Button2 } from '../../components/ui2/Button';
import { Modal } from '../../components/ui/Modal';
import { NumInput } from '../../components/contratos/campos';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { useStore } from '../../store/useStore';
import { useCajaMontada } from '../../hooks/useCajaMontada';
import { CLAVE_CAJA_DESDE, sublineaDeCuenta, DIAS_AVISO, DIFERENCIA_AVISO, comprobarApunte, mapSaldo, ordenarSaldos, toDbSaldo, validarSaldo, type EntradaSaldo, type RawSaldo, type SaldoCaja } from '../../lib/caja';
import type { Movimiento } from '../../lib/movimientos';
import { labelSublinea } from '../../lib/sublineas';

const hoy = () => new Date().toISOString().slice(0, 10);
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
};
const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const errorTexto = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : 'No se pudo completar.');
const haceDias = (d: number | null) => (d === null ? 'sin ningún saldo' : d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);
const METODOS = [['efectivo', 'Papel'], ['transferencia', 'Transferencia'], ['tarjeta', 'Tarjeta'], ['bizum', 'Bizum'], ['cheque', 'Cheque'], ['otro', 'Otro']] as const;
const metodoTexto = (k: string) => (METODOS.find(([x]) => x === k)?.[1] ?? k).toLowerCase();
const m = '/lineas/montada-sound';
const rutaDe = (x: Movimiento) => x.origen === 'cobro' ? `${m}/eventos?abrir=${encodeURIComponent(x.origenId)}` : x.origen === 'gasto_evento' ? `${m}/gastos-eventos?abrir=${encodeURIComponent(x.origenId)}`
  : x.origen === 'gasto_general' ? `${m}/gastos?abrir=${encodeURIComponent(x.origenId)}` : x.origen === 'inversion' ? `${m}/inversiones` : `${m}/reparto-socios`;

function FilaMov({ x }: { x: Movimiento }) {
  return <Link to={rutaDe(x)} className="list-row hover:bg-black/[.03]">
    <span className="list-main"><b>{x.concepto}</b><small>{fechaCorta(x.fecha)}{x.contraparte ? ` · ${x.contraparte}` : ''}{x.metodo ? ` · ${metodoTexto(x.metodo)}` : ''}</small></span>
    <span className={`num text-[13.5px] ${x.tipo === 'Entrada' ? 'text-[#1f7a4d]' : ''}`}>{x.tipo === 'Entrada' ? '+' : '−'}{eur(x.total)}</span>
  </Link>;
}

/** Caja de La Montada: saldo calculado de cada cuenta desde el último saldo real apuntado. */
export function MontadaCaja() {
  const canCreate = useAuthStore((s) => s.canCreateLinea('montada_sound'));
  const canEdit = useAuthStore((s) => s.canEditLinea('montada_sound'));
  const canDelete = useAuthStore((s) => s.canDeleteLinea('montada_sound'));
  const store = useStore();
  const confirm = useConfirmStore((s) => s.show);
  const { cuentas, setCuentas, saldos, setSaldos, desde, setDesde, est, cargando, error: errCarga } = useCajaMontada();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ id?: string; e: EntradaSaldo } | null>(null);
  const [activar, setActivar] = useState<Record<string, number | undefined> | null>(null);
  const [metodos, setMetodos] = useState<{ cuentaId: string; valores: string[] } | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [verTodo, setVerTodo] = useState(false);

  const nombreCuenta = (id: string) => cuentas.find((c) => c.id === id)?.nombre ?? 'Cuenta borrada';
  const quien = (uid?: string) => store.usuarios.find((u) => u.id === uid)?.nombre;
  const historial = verTodo ? saldos : saldos.slice(0, 15);
  const activas = cuentas.filter((c) => c.activa);
  const deHoy = (cuentaId: string) => saldos.find((x) => x.cuentaId === cuentaId && x.fecha === hoy());

  const abrir = (cuentaId?: string) => { setError(''); setForm({ e: { cuentaId: cuentaId ?? est.filas[0]?.cuenta.id ?? '', fecha: hoy(), importe: undefined, nota: '' } }); };
  const editar = (s: SaldoCaja) => { setError(''); setForm({ id: s.id, e: { cuentaId: s.cuentaId, fecha: s.fecha, importe: s.importe, nota: s.nota ?? '' } }); };
  const fila = form ? est.filas.find((f) => f.cuenta.id === form.e.cuentaId) : undefined;
  const prueba = est.activa && fila && form && !form.id ? comprobarApunte(fila, form.e.fecha) : null;

  const guardar = async () => {
    if (!form) return;
    const err = validarSaldo(form.e, cuentas, hoy()) ?? (est.activa && desde && form.e.fecha < desde ? `Con la caja calculada, los saldos van desde el ${fechaCorta(desde)}.` : null);
    if (err) { setError(err); return; }
    setBusy(true); setError('');
    try {
      const filaDb = toDbSaldo(form.e);
      const r = form.id
        ? await supabase.from('saldos_caja').update(filaDb).eq('id', form.id).select().single()
        : await supabase.from('saldos_caja').insert(filaDb).select().single();
      if (r.error) throw r.error;
      const g = mapSaldo(r.data as RawSaldo);
      setSaldos((old) => ordenarSaldos(form.id ? old.map((x) => (x.id === g.id ? g : x)) : [g, ...old]));
      setForm(null);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  };

  const borrar = (s: SaldoCaja) => confirm(`¿Borrar el saldo de ${nombreCuenta(s.cuentaId)} del ${fechaCorta(s.fecha)}?`, async () => {
    setBusy(true); setError('');
    try {
      const { data, error: e } = await supabase.from('saldos_caja').delete().eq('id', s.id).select('id').single();
      if (e || !data) throw e ?? Error('No se pudo borrar.');
      setSaldos((old) => old.filter((x) => x.id !== s.id)); setForm(null);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  });

  /** Arranque: el saldo real de hoy de cada cuenta es el punto de partida; lo anterior no cuenta. */
  const guardarActivar = async () => {
    if (!activar) return;
    if (activas.some((c) => !Number.isFinite(activar[c.id]))) { setError('Escribe el saldo real de hoy de cada cuenta.'); return; }
    setBusy(true); setError('');
    try {
      const f = hoy();
      // Si ya hay un saldo de hoy en la cuenta se usa ese (se corrige si cambia); si no, se apunta.
      const nuevos: SaldoCaja[] = [], cambiados: SaldoCaja[] = [];
      for (const c of activas) {
        const ya = deHoy(c.id), importe = activar[c.id]!;
        if (ya && ya.importe === importe) continue;
        const r = ya
          ? await supabase.from('saldos_caja').update({ importe }).eq('id', ya.id).select().single()
          : await supabase.from('saldos_caja').insert(toDbSaldo({ cuentaId: c.id, fecha: f, importe, nota: 'Saldo inicial de la caja calculada' })).select().single();
        if (r.error) throw r.error;
        (ya ? cambiados : nuevos).push(mapSaldo(r.data as RawSaldo));
      }
      const a = await supabase.from('ajustes_linea').upsert({ linea: 'montada_sound', clave: CLAVE_CAJA_DESDE, valor: f, updated_at: new Date().toISOString() });
      if (a.error) throw a.error;
      setSaldos((old) => ordenarSaldos([...nuevos, ...old.map((x) => cambiados.find((y) => y.id === x.id) ?? x)]));
      setDesde(f); setActivar(null);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  };

  const guardarMetodos = async () => {
    if (!metodos) return;
    setBusy(true); setError('');
    try {
      // Dentro de cada apartado, un método solo puede ir a una cuenta: se quita de las demás.
      const suya = cuentas.find((c) => c.id === metodos.cuentaId)!, hermanas = cuentas.filter((c) => sublineaDeCuenta(c) === sublineaDeCuenta(suya));
      for (const c of hermanas) {
        const nuevos = c.id === metodos.cuentaId ? metodos.valores : c.metodos.filter((x) => !metodos.valores.includes(x));
        if (nuevos.join() === c.metodos.join()) continue;
        const { error: e } = await supabase.from('cuentas_caja').update({ metodos: nuevos }).eq('id', c.id);
        if (e) throw e;
      }
      setCuentas((old) => old.map((c) => (!hermanas.some((x) => x.id === c.id) ? c : { ...c, metodos: c.id === metodos.cuentaId ? metodos.valores : c.metodos.filter((x) => !metodos.valores.includes(x)) })));
      setMetodos(null);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  };

  /** Guarda la cuenta en el cobro, gasto, movimiento de socio o compra de donde sale el movimiento. */
  const asignar = async (x: Movimiento, cuentaId: string) => {
    if (!cuentaId) return;
    setBusy(true); setError('');
    try {
      const ok = x.origen === 'cobro' ? await store.updateIngreso(x.origenId, x.pago === 'reserva' ? { cuentaReserva: cuentaId } : x.pago === 'reserva2' ? { cuentaReserva2: cuentaId } : { cuentaPago: cuentaId })
        : x.origen === 'gasto_evento' ? await store.updateGastoEvento(x.origenId, { cuentaId })
          : x.origen === 'gasto_general' ? await store.updateGasto(x.origenId, { cuentaId })
            : x.origen === 'socio' ? await store.updateMovimientoSocio(x.origenId, { cuentaId })
              : (await store.updateEquipo(x.origenId, { cuentaId })).success;
      if (!ok) throw new Error(`No se pudo guardar la cuenta de «${x.concepto}».`);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  };

  const setE = <K extends keyof EntradaSaldo>(k: K, v: EntradaSaldo[K]) => form && setForm({ ...form, e: { ...form.e, [k]: v } });
  const dif = prueba?.calculado != null && form?.e.importe !== undefined && Number.isFinite(form.e.importe) ? Math.round((form.e.importe - prueba.calculado) * 100) / 100 : null;

  return (
    <div>
      <PageHeader title="Caja"><CajaSwitch />{canCreate && cuentas.length > 0 && <Button2 onClick={() => abrir()}>{est.activa ? 'Apuntar saldo real' : 'Apuntar saldo'}</Button2>}</PageHeader>
      {(error || errCarga) && !form && !activar && !metodos && <div role="alert" className="banner banner-danger mb-4">{error || errCarga}</div>}

      {cargando ? <p className="text-ink-3 text-[14px]">Cargando…</p> : (
        <div className="dash-wrap"><div className="dash">
          {!est.activa && <Widget title="Caja calculada">
            <p className="text-[14px]">Ahora la caja es el último saldo que se apunta a mano. Con la caja calculada, cada cuenta parte del saldo real de hoy y suma los cobros y resta los pagos que se apunten en la app. Lo anterior no se recalcula.</p>
            {canEdit && <Btn type="button" variant="primary" className="mt-3" onClick={() => { setError(''); setActivar(Object.fromEntries(activas.map((c) => [c.id, deHoy(c.id)?.importe]))); }}>Activar con el saldo real de hoy</Btn>}
          </Widget>}

          <Widget className="d-6" title={est.activa ? 'Total en caja (calculado)' : 'Total en caja'}>
            <p className="num text-[34px] font-semibold tracking-[-0.03em] -mt-2"><Money value={est.total} cents /></p>
            <p className="text-[13.5px] text-ink-3 mt-1">
              Banco <span className="num">{eur(est.banco)}</span> · Papel <span className="num">{eur(est.efectivo)}</span>
              {est.activa ? <> · calculada desde el {fechaCorta(est.desde)}</> : est.ultimoApunte ? <> · último apunte el {fechaCorta(est.ultimoApunte)}</> : ' · todavía sin apuntes'}
            </p>
            {est.avisos.length > 0 && <div role="status" className="banner banner-warn mt-4 text-[13.5px]">Más de {DIAS_AVISO} días sin apuntar el saldo real: <b>{est.avisos.join(', ')}</b>.</div>}
            {est.descuadres.length > 0 && <div role="status" className="banner banner-warn mt-2 text-[13.5px]">Descuadre de más de {DIFERENCIA_AVISO} € en el último apunte: <b>{est.descuadres.join(', ')}</b>.</div>}
          </Widget>

          <Widget className="d-6" title="Por cuenta">
            <div className="space-y-1">
              {est.filas.map((f) => (
                <div key={f.cuenta.id}>
                  <div className="list-row flex-wrap gap-y-1">
                    <span className="list-main"><b>{f.cuenta.nombre}</b> <span className="text-[12px] text-ink-3">{labelSublinea(sublineaDeCuenta(f.cuenta))}</span>
                      <small>{f.ultimo ? `Saldo real ${eur(f.ultimo.importe)} el ${fechaCorta(f.ultimo.fecha)} (${haceDias(f.dias)})` : 'Sin saldo real'}{est.activa && f.ultimo ? ` · ${f.movimientos.length} movimientos después` : ''}</small>
                      {est.activa && <small>Métodos: {f.cuenta.metodos.length ? f.cuenta.metodos.map(metodoTexto).join(', ') : 'ninguno'}{canEdit && <> · <button type="button" className="underline" onClick={() => { setError(''); setMetodos({ cuentaId: f.cuenta.id, valores: [...f.cuenta.metodos] }); }}>cambiar</button></>}</small>}
                    </span>
                    {f.desactualizada && <Pill tone="warning">{f.ultimo ? `${f.dias} días` : 'Falta'}</Pill>}
                    {f.descuadrada && <Pill tone="warning">descuadre {eur(f.descuadre!)}</Pill>}
                    <b className="num">{f.calculado !== null ? eur(f.calculado) : '—'}</b>
                    {est.activa && f.movimientos.length > 0 && <Btn type="button" variant="ghost" onClick={() => setAbierta(abierta === f.cuenta.id ? null : f.cuenta.id)}>{abierta === f.cuenta.id ? 'Ocultar' : 'Ver'}</Btn>}
                    {canCreate && <Btn type="button" variant="ghost" onClick={() => abrir(f.cuenta.id)}>{est.activa ? 'Saldo real' : 'Apuntar'}</Btn>}
                  </div>
                  {abierta === f.cuenta.id && <div className="ml-4 mb-2">{f.movimientos.map((x) => <FilaMov key={x.id} x={x} />)}</div>}
                </div>
              ))}
            </div>
          </Widget>

          {est.activa && est.sinCuenta.length > 0 && <Widget title={`Sin cuenta · ${est.sinCuenta.length}`}>
            <p className="text-[13px] text-ink-3 mb-2">No dicen cuenta ni tienen un método asignado a una cuenta, así que no suman en ninguna. Elige la cuenta y se guarda en su cobro o gasto.</p>
            {est.sinCuenta.map((x) => (
              <div key={x.id} className="list-row flex-wrap gap-y-1">
                <span className="list-main"><b>{x.concepto}</b><small>{fechaCorta(x.fecha)}{x.contraparte ? ` · ${x.contraparte}` : ''}{x.metodo ? ` · ${metodoTexto(x.metodo)}` : ' · sin método'}</small></span>
                <span className={`num text-[13.5px] ${x.tipo === 'Entrada' ? 'text-[#1f7a4d]' : ''}`}>{x.tipo === 'Entrada' ? '+' : '−'}{eur(x.total)}</span>
                {canEdit && <select aria-label={`Cuenta de ${x.concepto}`} className="input-form w-auto" disabled={busy} value="" onChange={(e) => void asignar(x, e.target.value)}>
                  <option value="">Elegir cuenta…</option>{activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>}
              </div>
            ))}
          </Widget>}

          <Widget title="Historial de saldos reales">
            {saldos.length === 0 ? <p className="text-ink-3 text-[14px]">Todavía no hay saldos.</p> : <>
              {historial.map((s) => (
                <div key={s.id} className="list-row flex-wrap gap-y-1">
                  <span className="list-main"><b>{nombreCuenta(s.cuentaId)}</b>
                    <small>{fechaCorta(s.fecha)}{quien(s.createdBy) ? ` · apuntado por ${quien(s.createdBy)}` : ''}{s.nota ? ` · ${s.nota}` : ''}{est.activa && desde && s.fecha < desde ? ' · antes de la caja calculada' : ''}</small></span>
                  <b className="num">{eur(s.importe)}</b>
                  {canEdit && <Btn type="button" variant="ghost" onClick={() => editar(s)}>Editar</Btn>}
                </div>
              ))}
              {saldos.length > 15 && <Btn type="button" variant="ghost" onClick={() => setVerTodo(!verTodo)}>{verTodo ? 'Ver menos' : `Ver los ${saldos.length}`}</Btn>}
            </>}
          </Widget>
        </div></div>
      )}

      <Modal isOpen={!!form} onClose={() => !busy && setForm(null)} title={form?.id ? 'Editar saldo' : est.activa ? 'Apuntar saldo real' : 'Apuntar saldo'} size="md">
        {form && <form onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <fieldset disabled={busy}>
            <FormGroup>
              <Field label="Cuenta" wide>
                <select className="input-form" value={form.e.cuentaId} onChange={(ev) => setE('cuentaId', ev.target.value)}>
                  {cuentas.filter((c) => c.activa || c.id === form.e.cuentaId).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </Field>
              <Field label="Fecha"><input type="date" className="input-form" min={est.activa && !form.id ? desde ?? undefined : undefined} max={hoy()} value={form.e.fecha} onChange={(ev) => setE('fecha', ev.target.value)} /></Field>
              <Field label="Saldo real (€)" hint="Lo que hay en la cuenta al final de ese día"><NumInput min="-1000000" value={form.e.importe} cero onChange={(v) => setE('importe', v)} /></Field>
              <Field label="Nota (opcional)" wide><input className="input-form" value={form.e.nota} onChange={(ev) => setE('nota', ev.target.value)} /></Field>
            </FormGroup>
          </fieldset>
          {prueba && prueba.calculado !== null && <div className="mt-3 text-[13.5px] space-y-1">
            <p>Según la app, ese día la cuenta tiene <b className="num">{eur(prueba.calculado)}</b>.{dif !== null && <> Diferencia: <b className={`num ${Math.abs(dif) > DIFERENCIA_AVISO ? 'text-[#c0392b]' : ''}`}>{dif > 0 ? '+' : ''}{eur(dif)}</b>{dif !== 0 && ' (falta apuntar algo o hay un importe mal)'}.</>}</p>
            <p className="text-ink-3">El saldo real pasa a ser el nuevo punto de partida. Movimientos desde el último apunte ({fila?.ultimo ? fechaCorta(fila.ultimo.fecha) : '—'}):</p>
            {prueba.movimientos.length === 0 ? <p className="text-ink-3">Ninguno.</p> : <div className="max-h-[260px] overflow-y-auto">{prueba.movimientos.map((x) => <FilaMov key={x.id} x={x} />)}</div>}
          </div>}
          <div className="sheet-actions">
            {form.id && canDelete && <Btn type="button" variant="danger" size="lg" disabled={busy} onClick={() => { const s = saldos.find((x) => x.id === form.id); if (s) borrar(s); }}>Borrar</Btn>}
            <Btn type="button" size="lg" disabled={busy} onClick={() => setForm(null)}>Cancelar</Btn>
            {(form.id ? canEdit : canCreate) && <Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn>}
          </div>
        </form>}
      </Modal>

      <Modal isOpen={!!activar} onClose={() => !busy && setActivar(null)} title="Activar la caja calculada" size="md">
        {activar && <form onSubmit={(ev) => { ev.preventDefault(); void guardarActivar(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <p className="text-[13.5px] text-ink-2 mb-3">Escribe lo que hay hoy ({fechaCorta(hoy())}) en cada cuenta (si ya se apuntó hoy, sale ese saldo). Ese es el saldo inicial: lo de hoy y antes se queda como está y no cuenta para la caja.</p>
          <fieldset disabled={busy}><FormGroup>
            {activas.map((c) => <Field key={c.id} label={`${c.nombre} (€)`}><NumInput min="-1000000" cero value={activar[c.id]} onChange={(v) => setActivar({ ...activar, [c.id]: v })} /></Field>)}
          </FormGroup></fieldset>
          <div className="sheet-actions">
            <Btn type="button" size="lg" disabled={busy} onClick={() => setActivar(null)}>Cancelar</Btn>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Activar'}</Btn>
          </div>
        </form>}
      </Modal>

      <Modal isOpen={!!metodos} onClose={() => !busy && setMetodos(null)} title={metodos ? `Métodos de ${nombreCuenta(metodos.cuentaId)}` : ''} size="sm">
        {metodos && <form onSubmit={(ev) => { ev.preventDefault(); void guardarMetodos(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <p className="text-[13px] text-ink-3 mb-2">Los cobros y pagos con estos métodos que no digan cuenta van a esta. Cada método solo puede ir a una cuenta del mismo apartado.</p>
          <div className="space-y-2">{METODOS.map(([k, label]) => <label key={k} className="flex items-center gap-2 text-[14px]"><input type="checkbox" checked={metodos.valores.includes(k)} onChange={(e) => setMetodos({ ...metodos, valores: e.target.checked ? [...metodos.valores, k] : metodos.valores.filter((x) => x !== k) })} />{label}</label>)}</div>
          <div className="sheet-actions">
            <Btn type="button" size="lg" disabled={busy} onClick={() => setMetodos(null)}>Cancelar</Btn>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>Guardar</Btn>
          </div>
        </form>}
      </Modal>
    </div>
  );
}
