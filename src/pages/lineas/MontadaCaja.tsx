import { useEffect, useState } from 'react';
import { PageHeader, Widget, Money, Btn, Field, FormGroup, Pill } from '../../components/kit';
import { Button2 } from '../../components/ui2/Button';
import { Modal } from '../../components/ui/Modal';
import { NumInput } from '../../components/contratos/campos';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { useStore } from '../../store/useStore';
import { estadoCaja, mapCuenta, mapSaldo, ordenarSaldos, toDbSaldo, validarSaldo, DIAS_AVISO, type CuentaCaja, type SaldoCaja, type EntradaSaldo, type RawCuenta, type RawSaldo } from '../../lib/caja';

const hoy = () => new Date().toISOString().slice(0, 10);
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
};
const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const errorTexto = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : 'No se pudo completar.');
const haceDias = (d: number | null) => (d === null ? 'sin ningún saldo' : d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);

/** Caja de La Montada: último saldo de cada cuenta (Revolut, BBVA, Efectivo…), guardado en la base de datos. */
export function MontadaCaja() {
  const canCreate = useAuthStore((s) => s.canCreateLinea('montada_sound'));
  const canEdit = useAuthStore((s) => s.canEditLinea('montada_sound'));
  const canDelete = useAuthStore((s) => s.canDeleteLinea('montada_sound'));
  const usuarios = useStore((s) => s.usuarios);
  const confirm = useConfirmStore((s) => s.show);
  const [cuentas, setCuentas] = useState<CuentaCaja[]>([]);
  const [saldos, setSaldos] = useState<SaldoCaja[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ id?: string; e: EntradaSaldo } | null>(null);
  const [verTodo, setVerTodo] = useState(false);

  useEffect(() => {
    let activo = true;
    void Promise.all([
      supabase.from('cuentas_caja').select('*').eq('linea', 'montada_sound').order('orden'),
      supabase.from('saldos_caja').select('*').order('fecha', { ascending: false }),
    ]).then(([c, s]) => {
      if (!activo) return;
      if (c.error || s.error) setError((c.error ?? s.error)!.message);
      else { setCuentas((c.data ?? []).map((r) => mapCuenta(r as RawCuenta))); setSaldos(ordenarSaldos((s.data ?? []).map((r) => mapSaldo(r as RawSaldo)))); }
      setCargando(false);
    });
    return () => { activo = false; };
  }, []);

  const est = estadoCaja(cuentas, saldos, hoy());
  const nombreCuenta = (id: string) => cuentas.find((c) => c.id === id)?.nombre ?? 'Cuenta borrada';
  const quien = (uid?: string) => usuarios.find((u) => u.id === uid)?.nombre;
  const historial = verTodo ? saldos : saldos.slice(0, 15);

  const abrir = (cuentaId?: string) => { setError(''); setForm({ e: { cuentaId: cuentaId ?? est.filas[0]?.cuenta.id ?? '', fecha: hoy(), importe: undefined, nota: '' } }); };
  const editar = (s: SaldoCaja) => { setError(''); setForm({ id: s.id, e: { cuentaId: s.cuentaId, fecha: s.fecha, importe: s.importe, nota: s.nota ?? '' } }); };

  const guardar = async () => {
    if (!form) return;
    const err = validarSaldo(form.e, cuentas, hoy());
    if (err) { setError(err); return; }
    setBusy(true); setError('');
    try {
      const fila = toDbSaldo(form.e);
      const r = form.id
        ? await supabase.from('saldos_caja').update(fila).eq('id', form.id).select().single()
        : await supabase.from('saldos_caja').insert(fila).select().single();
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

  const setE = <K extends keyof EntradaSaldo>(k: K, v: EntradaSaldo[K]) => form && setForm({ ...form, e: { ...form.e, [k]: v } });

  return (
    <div>
      <PageHeader title="Caja">{canCreate && cuentas.length > 0 && <Button2 onClick={() => abrir()}>Apuntar saldo</Button2>}</PageHeader>
      {error && !form && <div role="alert" className="banner banner-danger mb-4">{error}</div>}

      {cargando ? <p className="text-ink-3 text-[14px]">Cargando…</p> : (
        <div className="dash-wrap"><div className="dash">
          <Widget className="d-6" title="Total en caja">
            <p className="num text-[34px] font-semibold tracking-[-0.03em] -mt-2"><Money value={est.total} cents /></p>
            <p className="text-[13.5px] text-ink-3 mt-1">
              Banco <span className="num">{eur(est.banco)}</span> · Efectivo <span className="num">{eur(est.efectivo)}</span>
              {est.ultimoApunte ? <> · último apunte el {fechaCorta(est.ultimoApunte)}</> : ' · todavía sin apuntes'}
            </p>
            {est.avisos.length > 0 && <div role="status" className="banner banner-warn mt-4 text-[13.5px]">
              Sin apuntar o sin actualizar en más de {DIAS_AVISO} días: <b>{est.avisos.join(', ')}</b>.
            </div>}
          </Widget>

          <Widget className="d-6" title="Por cuenta">
            <div className="space-y-1">
              {est.filas.map((f) => (
                <div key={f.cuenta.id} className="list-row">
                  <span className="list-main"><b>{f.cuenta.nombre}</b>
                    <small>{f.cuenta.tipo === 'efectivo' ? 'Efectivo' : 'Banco'} · {f.ultimo ? `${fechaCorta(f.ultimo.fecha)} (${haceDias(f.dias)})` : 'sin ningún saldo'}</small></span>
                  {f.desactualizada && <Pill tone="warning">{f.ultimo ? `${f.dias} días` : 'Falta'}</Pill>}
                  <b className="num">{f.ultimo ? eur(f.ultimo.importe) : '—'}</b>
                  {canCreate && <Btn type="button" variant="ghost" onClick={() => abrir(f.cuenta.id)}>Apuntar</Btn>}
                </div>
              ))}
            </div>
          </Widget>

          <Widget title="Historial de saldos">
            {saldos.length === 0 ? <p className="text-ink-3 text-[14px]">Todavía no hay saldos. Pulsa «Apuntar saldo».</p> : <>
              {historial.map((s) => (
                <div key={s.id} className="list-row flex-wrap gap-y-1">
                  <span className="list-main"><b>{nombreCuenta(s.cuentaId)}</b>
                    <small>{fechaCorta(s.fecha)}{quien(s.createdBy) ? ` · apuntado por ${quien(s.createdBy)}` : ''}{s.nota ? ` · ${s.nota}` : ''}</small></span>
                  <b className="num">{eur(s.importe)}</b>
                  {canEdit && <Btn type="button" variant="ghost" onClick={() => editar(s)}>Editar</Btn>}
                </div>
              ))}
              {saldos.length > 15 && <Btn type="button" variant="ghost" onClick={() => setVerTodo(!verTodo)}>{verTodo ? 'Ver menos' : `Ver los ${saldos.length}`}</Btn>}
            </>}
          </Widget>
        </div></div>
      )}

      <Modal isOpen={!!form} onClose={() => !busy && setForm(null)} title={form?.id ? 'Editar saldo' : 'Apuntar saldo'} size="md">
        {form && <form onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <fieldset disabled={busy}>
            <FormGroup>
              <Field label="Cuenta" wide>
                <select className="input-form" value={form.e.cuentaId} onChange={(ev) => setE('cuentaId', ev.target.value)}>
                  {cuentas.filter((c) => c.activa || c.id === form.e.cuentaId).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </Field>
              <Field label="Fecha"><input type="date" className="input-form" max={hoy()} value={form.e.fecha} onChange={(ev) => setE('fecha', ev.target.value)} /></Field>
              <Field label="Saldo (€)" hint="Lo que hay en la cuenta ese día"><NumInput min="-1000000" value={form.e.importe} cero onChange={(v) => setE('importe', v)} /></Field>
              <Field label="Nota (opcional)" wide><input className="input-form" value={form.e.nota} onChange={(ev) => setE('nota', ev.target.value)} /></Field>
            </FormGroup>
          </fieldset>
          <div className="sheet-actions">
            {form.id && canDelete && <Btn type="button" variant="danger" size="lg" disabled={busy} onClick={() => { const s = saldos.find((x) => x.id === form.id); if (s) borrar(s); }}>Borrar</Btn>}
            <Btn type="button" size="lg" disabled={busy} onClick={() => setForm(null)}>Cancelar</Btn>
            {(form.id ? canEdit : canCreate) && <Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn>}
          </div>
        </form>}
      </Modal>
    </div>
  );
}
