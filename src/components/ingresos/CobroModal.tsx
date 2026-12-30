import { useState } from 'react';
import type { Ingreso, PaymentMethod } from '../../types';
import { aplicarCobro, cobrosDeIngreso, pagosPosibles, type PagoNuevo } from '../../lib/cobros';
import { cobradoDe, desgloseCobro, ivaPorCobros, pendienteDe, tasaCobro, totalesEvento } from '../../lib/contabilidad';
import { DesgloseIva } from '../forms/DesgloseIva';
import { fmt } from '../../utils/helpers';
import { CuentaSelect } from '../forms/CuentaSelect';
import { sublineaDeIngreso } from '../../lib/sublineas';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

const NOMBRE: Record<PagoNuevo, string> = { reserva: 'Reserva', reserva2: 'Segunda reserva', resto: 'Resto del pago' };
const METODOS: [PaymentMethod, string][] = [['transferencia', 'Transferencia'], ['tarjeta', 'Tarjeta'], ['efectivo', 'Papel'], ['bizum', 'Bizum']];
const hoy = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Cobros de un evento: los que ya hay, apuntar uno nuevo o ir a editarlos. */
export function CobroModal({ ingreso, onClose, onGuardar, onEditar }: {
  ingreso: Ingreso; onClose: () => void; onEditar: () => void;
  onGuardar: (patch: Partial<Ingreso>) => Promise<boolean>;
}) {
  const cobros = cobrosDeIngreso(ingreso), pendiente = r2(pendienteDe(ingreso)), posibles = pagosPosibles(ingreso);
  const [pago, setPago] = useState<PagoNuevo>(cobros.length ? 'resto' : posibles[0]);
  const pct = tasaCobro(ingreso), porPartes = ivaPorCobros(ingreso);
  const ivaInicial = ingreso.restanteIncluyeIva ?? !porPartes;
  /** Base que hay que escribir para cobrar justo lo pendiente. */
  const baseSugerida = (conIva: boolean) => {
    const i = { ...ingreso, restanteIncluyeIva: conIva };
    const falta = r2(pendienteDe(porPartes ? { ...i, ...totalesEvento(i) } : i));
    return String(conIva ? r2(falta / (1 + pct / 100)) : falta);
  };
  const [conIva, setConIva] = useState(ivaInicial);
  const [importe, setImporte] = useState(cobros.length ? baseSugerida(ivaInicial) : '');
  const [fecha, setFecha] = useState(hoy);
  const [metodo, setMetodo] = useState<PaymentMethod>('transferencia');
  const [cuenta, setCuenta] = useState<string | undefined>();
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cambiarPago = (p: PagoNuevo) => { setPago(p); setImporte(p === 'resto' ? baseSugerida(conIva) : ''); setError(''); };
  const cambiarIva = (v: boolean) => { if (pago === 'resto' && importe === baseSugerida(conIva)) setImporte(baseSugerida(v)); setConIva(v); setError(''); };
  const guardar = async () => {
    setError('');
    let patch: Partial<Ingreso>;
    try { patch = aplicarCobro(ingreso, { pago, importe: Number(importe), fecha, metodo, cuenta, incluyeIva: conIva }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Revisa los datos del cobro.'); return; }
    setGuardando(true);
    const ok = await onGuardar(patch);
    setGuardando(false);
    if (ok) onClose(); else setError('No se pudo guardar el cobro. Vuelve a intentarlo.');
  };

  return (
    <Modal isOpen onClose={onClose} title={`Cobros — ${ingreso.concepto}`} size="sm">
      <div className="space-y-4">
        <dl className="grid grid-cols-3 gap-2 text-[13px]">
          <div><dt className="text-ink-3">Total con IVA</dt><dd className="num font-semibold">{fmt(ingreso.total)}</dd></div>
          <div><dt className="text-ink-3">Cobrado</dt><dd className="num font-semibold">{fmt(cobradoDe(ingreso))}</dd></div>
          <div><dt className="text-ink-3">Pendiente</dt><dd className="num font-semibold">{fmt(pendiente)}</dd></div>
        </dl>
        {cobros.length > 0 && <ul className="space-y-1 text-[13.5px]">{cobros.map((c) => (
          <li key={c.id} className="flex justify-between gap-3 rounded-lg bg-black/[.04] px-3 py-2"><span>{c.tipo} · {c.sinFecha ? 'sin fecha' : c.fecha.slice(0, 10)}</span><b className="num">{fmt(c.importe)}</b></li>
        ))}</ul>}
        {pendiente <= 0.004 ? <p className="text-[14px] text-ink-3">{ingreso.total > 0 ? 'Este evento ya está cobrado del todo.' : 'Este evento no tiene importe: ponlo antes de apuntar un cobro.'}</p> : (
          <div className="grid grid-cols-2 gap-4">
            <label className="label-form col-span-2">Qué cobras
              <select className="input-form mt-1" value={pago} onChange={(e) => cambiarPago(e.target.value as PagoNuevo)}>{posibles.map((p) => <option key={p} value={p}>{NOMBRE[p]}</option>)}</select>
            </label>
            <label className="label-form">Importe base (€)
              <input className="input-form num mt-1" type="number" min="0" step="0.01" inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} />
            </label>
            <label className="label-form">Fecha del cobro
              <input className="input-form mt-1" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </label>
            <label className="label-form">Método
              <select className="input-form mt-1" value={metodo} onChange={(e) => setMetodo(e.target.value as PaymentMethod)}>{METODOS.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select>
            </label>
            <label className="label-form">IVA
              <select className="input-form mt-1" value={String(conIva)} onChange={(e) => cambiarIva(e.target.value === 'true')}><option value="true">Con IVA ({pct} %)</option><option value="false">Sin IVA</option></select>
            </label>
            <DesgloseIva className="col-span-2" d={desgloseCobro(ingreso, Number(importe) || 0, conIva)} />
            <p className="col-span-2 text-xs text-ink-3">Escribe la base. «Con IVA» le suma el IVA y ese total es lo cobrado; «Sin IVA» es que se cobró tal cual.{porPartes && ' Este evento va al 0 %: el IVA de lo que cobres con IVA se suma al total del evento.'}</p>
            <CuentaSelect label="Se cobra en" sublinea={sublineaDeIngreso(ingreso)} className="col-span-2" value={cuenta} onChange={setCuenta} />
            {pago === 'resto' && (ingreso.pagosRecibidos ?? 0) > 0 && <p className="col-span-2 text-xs text-ink-3">Se sumará a los {fmt(ingreso.pagosRecibidos)} del pago anterior, y los dos quedarán con la fecha, el método y la cuenta de este cobro.</p>}
          </div>
        )}
        {error && <p role="alert" className="text-[13.5px] text-danger-600">{error}</p>}
        <div className="flex gap-3 pt-2">
          <Button variant="secondary" onClick={onEditar} className="flex-1">Editar cobros</Button>
          {pendiente > 0.004 && <Button variant="primary" disabled={guardando} onClick={() => void guardar()} className="flex-1">{guardando ? 'Guardando…' : 'Añadir cobro'}</Button>}
        </div>
      </div>
    </Modal>
  );
}
