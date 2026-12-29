import type { CSSProperties } from 'react';
import { Btn, Money, Pill } from '../kit';
import { COLOR_TIPO, resumenMes, saldoDe, type CuentaPersonal, type MovPersonal } from '../../lib/personal';
import { estadoTarjeta } from '../../lib/personalGastos';

const dia = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

/** Con qué pagas: lo gastado en el mes con cada una. Al pulsar una, se ve solo lo suyo. */
export function Tarjetas({ cuentas, movs, mes, hoy, elegida, onElegir, onCobro }: {
  cuentas: CuentaPersonal[]; movs: MovPersonal[]; mes: string; hoy: string; elegida: string; onElegir: (id: string) => void; onCobro: (c: CuentaPersonal, debe: number) => void;
}) {
  return (
    <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-4">{cuentas.map((c) => {
      const gastado = resumenMes(movs.filter((m) => m.cuentaId === c.id), mes).gastado, e = c.tipo === 'tarjeta' ? estadoTarjeta(c, movs, hoy) : null, on = elegida === c.id;
      return (
        <div key={c.id} className="rounded-[22px] bg-white p-4 flex flex-col" style={{ boxShadow: on ? `inset 0 0 0 2px ${COLOR_TIPO[c.tipo]}` : undefined } as CSSProperties}>
          <button type="button" className="text-left press flex-1 flex flex-col items-stretch justify-start" aria-pressed={on} onClick={() => onElegir(on ? '' : c.id)}>
            <span className="flex justify-between gap-2 text-[12.5px] text-ink-3"><span>{c.ambito === 'empresa' ? 'Empresa' : 'Personal'}</span>{e?.sinApuntar && <Pill tone="warning">Falta el cobro</Pill>}</span>
            <b className="block text-[15px] mt-0.5">{c.nombre}</b>
            <span className="num block text-[24px] font-semibold mt-2"><Money value={gastado} /></span>
            <span className="block text-[12.5px] text-ink-3">gastado este mes</span>
            <span className="block text-[13px] mt-2">{e ? <>Pendiente de cobro: <b className="num"><Money value={e.debe} /></b></> : <>Quedan <b className="num"><Money value={saldoDe(c, movs, hoy)} /></b></>}</span>
            {e?.desde && e.hasta && <span className="block text-[12.5px] text-ink-3">{e.sinApuntar ? 'Ya ha pasado la fecha de este mes.' : `Suele pasar del ${dia(e.desde)} al ${dia(e.hasta)}`}</span>}
          </button>
          {e && e.debe > 0 && <div className="mt-3"><Btn onClick={() => onCobro(c, e.debe)}>Me han pasado el cobro</Btn></div>}
        </div>);
    })}</div>
  );
}
