import { useState } from 'react';
import { PageHeader, Widget, Money, SplitBar, Dot, Btn, Field, FormGroup } from '../../components/kit';
import { Button2 } from '../../components/ui2/Button';
import { Modal } from '../../components/ui/Modal';
import { NumInput } from '../../components/contratos/campos';
import { useAuthStore } from '../../store/useAuthStore';
import { useConfirmStore } from '../../store/useConfirmStore';
import { CUENTAS, resumenCaja, validarGasto, leerCaja, ordenarGastos, cuentaEnSaldo, type Caja, type CuentaId, type GastoCaja } from '../../lib/caja';

const hoy = () => new Date().toISOString().slice(0, 10);
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
};
const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const nombre = (id: CuentaId) => CUENTAS.find((k) => k.id === id)!.label;

/** Se guarda en este navegador (no en la base de datos). Si el navegador no deja guardar, sigue funcionando en la sesión. */
const CLAVE = 'finanzas:caja-montada:v1';
const leer = () => { try { return leerCaja(localStorage.getItem(CLAVE), hoy()); } catch { return leerCaja(null, hoy()); } };
const escribir = (c: Caja) => { try { localStorage.setItem(CLAVE, JSON.stringify(c)); return true; } catch { return false; } };

/** Caja de La Montada: el dinero que hay (La Montada, su efectivo, Casino e Instalaciones) y lo que se gasta de ahí. */
export function MontadaCaja() {
  const puede = useAuthStore((s) => s.canEditLinea('montada_sound'));
  const confirm = useConfirmStore((s) => s.show);
  const [caja, setCajaState] = useState<Caja>(() => leer());
  const [aviso, setAviso] = useState('');
  const [saldos, setSaldos] = useState<Caja | null>(null);
  const [gasto, setGasto] = useState<{ nuevo: boolean; g: GastoCaja } | null>(null);
  const [error, setError] = useState('');

  const setCaja = (c: Caja) => { setCajaState(c); setAviso(escribir(c) ? '' : 'Este navegador no deja guardar: lo que apuntes se perderá al cerrar.'); };
  const r = resumenCaja(caja);
  const gastos = ordenarGastos(caja.gastos);
  const vacia = r.habia === 0 && caja.gastos.length === 0;

  const guardarSaldos = () => {
    if (!saldos) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(saldos.fechaSaldos)) { setError('Pon la fecha.'); return; }
    setCaja({ ...caja, fechaSaldos: saldos.fechaSaldos, saldos: saldos.saldos }); setSaldos(null);
  };
  const guardarGasto = () => {
    if (!gasto) return;
    const g = { ...gasto.g, concepto: gasto.g.concepto.trim() };
    const err = validarGasto(g);
    if (err) { setError(err); return; }
    setCaja({ ...caja, gastos: gasto.nuevo ? [...caja.gastos, g] : caja.gastos.map((x) => (x.id === g.id ? g : x)) }); setGasto(null);
  };
  const borrarGasto = (g: GastoCaja) => confirm(`¿Borrar el gasto «${g.concepto}»?`, () => { setCaja({ ...caja, gastos: caja.gastos.filter((x) => x.id !== g.id) }); setGasto(null); });

  return (
    <div>
      <PageHeader title="Caja">
        {puede && <div className="flex gap-2">
          <Button2 onClick={() => { setError(''); setSaldos({ ...caja, fechaSaldos: hoy() }); }}>Poner dinero que hay</Button2>
          <Button2 onClick={() => { setError(''); setGasto({ nuevo: true, g: { id: crypto.randomUUID(), fecha: hoy(), concepto: '', cuenta: 'montada', importe: 0 } }); }}>Apuntar gasto</Button2>
        </div>}
      </PageHeader>
      {aviso && <div role="alert" className="banner banner-danger mb-4">{aviso}</div>}

      {vacia ? (
        <Widget><p className="text-[14.5px]"><b>Todavía no has puesto el dinero que hay.</b></p>
          <p className="text-[13.5px] text-ink-3 mt-1">Pulsa «Poner dinero que hay» y escribe lo que hay en La Montada, su efectivo, Casino e Instalaciones. Luego apunta los gastos y verás lo que queda.</p></Widget>
      ) : (
        <div className="dash-wrap"><div className="dash">
          <Widget className="d-6" title="Queda en caja">
            <p className="num text-[34px] font-semibold tracking-[-0.03em] -mt-2"><Money value={r.queda} cents /></p>
            <p className="text-[13.5px] text-ink-3 mt-1">Había <span className="num">{eur(r.habia)}</span> el {fechaCorta(caja.fechaSaldos)} · gastado <span className="num">{eur(r.gastado)}</span></p>
            <div className="mt-5"><SplitBar parts={r.cuentas.map((c) => ({ value: c.queda, color: c.color, label: c.label }))} /></div>
            <p className="text-[13.5px] mt-4">La Montada en total (banco + efectivo): <b className="num">{eur(r.montadaQueda)}</b></p>
          </Widget>

          <Widget className="d-6" title="Por apartado">
            <dl className="space-y-3 text-[14px]">
              {r.cuentas.map((c) => (
                <div key={c.id} className="flex justify-between gap-3">
                  <dt className="flex items-center gap-2"><Dot color={c.color} />{c.label}</dt>
                  <dd className="text-right"><b className={`num ${c.queda < 0 ? 'text-[#c0392b]' : ''}`}>{eur(c.queda)}</b>
                    {c.gastado > 0 && <small className="block text-ink-3 num">había {eur(c.habia)} − gastado {eur(c.gastado)}</small>}</dd>
                </div>
              ))}
            </dl>
          </Widget>

          <Widget title="Gastos">
            {gastos.length === 0 ? <p className="text-ink-3 text-[14px]">Sin gastos apuntados.</p> : gastos.map((g) => {
              const cuenta = cuentaEnSaldo(caja, g);
              return (
                <div key={g.id} className={`list-row flex-wrap gap-y-1 ${cuenta ? '' : 'opacity-50'}`}>
                  <span className="list-main"><b>{g.concepto}</b>
                    <small>{fechaCorta(g.fecha)} · {nombre(g.cuenta)}{cuenta ? '' : ' · anterior al dinero que pusiste, no se resta'}</small></span>
                  <b className="num">−{eur(g.importe)}</b>
                  {puede && <Btn type="button" variant="ghost" onClick={() => { setError(''); setGasto({ nuevo: false, g }); }}>Editar</Btn>}
                </div>
              );
            })}
          </Widget>
        </div></div>
      )}
      <p className="text-[12.5px] text-ink-3 mt-4">La caja se guarda en este navegador: lo que apuntes aquí no se ve desde otro ordenador o móvil.</p>

      <Modal isOpen={!!saldos} onClose={() => setSaldos(null)} title="Dinero que hay" size="md">
        {saldos && <form onSubmit={(ev) => { ev.preventDefault(); guardarSaldos(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <FormGroup>
            <Field label="Fecha" hint="Los gastos desde este día se restan de aquí"><input type="date" className="input-form" value={saldos.fechaSaldos} onChange={(ev) => setSaldos({ ...saldos, fechaSaldos: ev.target.value })} /></Field>
            {CUENTAS.map((k) => (
              <Field key={k.id} label={`${k.label} (€)`}>
                <NumInput min="-1000000" value={saldos.saldos[k.id] || undefined} onChange={(v) => setSaldos({ ...saldos, saldos: { ...saldos.saldos, [k.id]: v ?? 0 } })} />
              </Field>
            ))}
            <div className="field field-wide text-[13.5px] text-ink-2"><p>Total: <b className="num">{eur(CUENTAS.reduce((a, k) => a + (saldos.saldos[k.id] || 0), 0))}</b></p></div>
          </FormGroup>
          <div className="sheet-actions">
            <Btn type="button" size="lg" onClick={() => setSaldos(null)}>Cancelar</Btn>
            <Btn type="submit" variant="primary" size="lg">Guardar</Btn>
          </div>
        </form>}
      </Modal>

      <Modal isOpen={!!gasto} onClose={() => setGasto(null)} title={gasto?.nuevo ? 'Apuntar gasto' : 'Editar gasto'} size="md">
        {gasto && <form onSubmit={(ev) => { ev.preventDefault(); guardarGasto(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <FormGroup>
            <Field label="En qué se ha gastado" wide><input className="input-form" value={gasto.g.concepto} placeholder="Ej. gasolina, cables, gestoría" onChange={(ev) => setGasto({ ...gasto, g: { ...gasto.g, concepto: ev.target.value } })} /></Field>
            <Field label="Importe (€)"><NumInput value={gasto.g.importe || undefined} onChange={(v) => setGasto({ ...gasto, g: { ...gasto.g, importe: v ?? 0 } })} /></Field>
            <Field label="Fecha"><input type="date" className="input-form" value={gasto.g.fecha} onChange={(ev) => setGasto({ ...gasto, g: { ...gasto.g, fecha: ev.target.value } })} /></Field>
            <Field label="Sale de" wide>
              <select className="input-form" value={gasto.g.cuenta} onChange={(ev) => setGasto({ ...gasto, g: { ...gasto.g, cuenta: ev.target.value as CuentaId } })}>
                {CUENTAS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
            </Field>
          </FormGroup>
          <div className="sheet-actions">
            {!gasto.nuevo && <Btn type="button" variant="danger" size="lg" onClick={() => borrarGasto(gasto.g)}>Borrar</Btn>}
            <Btn type="button" size="lg" onClick={() => setGasto(null)}>Cancelar</Btn>
            <Btn type="submit" variant="primary" size="lg">Guardar</Btn>
          </div>
        </form>}
      </Modal>
    </div>
  );
}
