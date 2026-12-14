import { useMemo, useState } from 'react';
import { Widget, Btn, Field, FormGroup, Segmented, Dot, Pill } from '../kit';
import { Modal } from '../ui/Modal';
import { NumInput } from '../contratos/campos';
import { supabase } from '../../lib/supabase';
import { useStore } from '../../store/useStore';
import { useAuthStore } from '../../store/useAuthStore';
import { resolveLinea } from '../../config/resolveLinea';
import { uid } from '../../utils/helpers';
import { SUBLINEAS, labelSublinea, type SublineaId } from '../../lib/sublineas';
import { CobradoPorTrabajo, MarcarGastosSocios } from './TrabajoSocios';
import { sinCapital } from '../../lib/aportaciones';
import { calcularReparto, mapPorcentaje, porcentajesVigentes, trimestreDe, validarRegistro, type AsignacionReparto } from '../../lib/repartoTrimestre';
import type { useDatosReparto } from '../../hooks/useDatosReparto';

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const hoy = () => new Date().toISOString().slice(0, 10);
const errorTexto = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : 'No se pudo completar.');
type Q = 1 | 2 | 3 | 4;

/** Reparte un importe entre las sublíneas en proporción a lo que le toca al socio en cada una (si no le toca nada, sin sublínea). */
function repartirPorSublinea(movimientoId: string, total: number, porSublinea: Record<SublineaId, number> | undefined, anio?: number, q?: Q): AsignacionReparto[] {
  const base = { movimientoId, anio: anio ?? 0, trimestre: (q ?? 1) as Q };
  const pos = SUBLINEAS.map((s) => ({ id: s.id, v: Math.max(0, porSublinea?.[s.id] ?? 0) })).filter((x) => x.v > 0);
  const suma = pos.reduce((a, x) => a + x.v, 0);
  if (!suma) return [{ ...base, sublinea: null, importe: total }];
  let resto = Math.round(total * 100);
  return pos.map((x, k) => { const c = k === pos.length - 1 ? resto : Math.round(total * 100 * x.v / suma); resto -= c; return { ...base, sublinea: x.id, importe: c / 100 }; }).filter((a) => a.importe > 0);
}

/** Reparto del trimestre de La Montada por sublínea, con colchón de caja y registro de todos los socios a la vez. */
export function RepartoTrimestre({ datos }: { datos: ReturnType<typeof useDatosReparto> }) {
  const store = useStore();
  const canEdit = useAuthStore((s) => s.canEditLinea('montada_sound'));
  const canCreate = useAuthStore((s) => s.canCreateLinea('montada_sound'));
  const actual = trimestreDe(hoy());
  const [year, setYear] = useState(actual.year);
  const [q, setQ] = useState<Q>(actual.q);
  const { porcentajes, setPorcentajes, colchon, setColchon, saldoCaja, asignaciones, cargando, guardarAsignaciones } = datos;
  const [error, setError] = useState(datos.error);
  const [busy, setBusy] = useState(false);
  const [registro, setRegistro] = useState<{ fecha: string; nota: string; importes: Record<string, number> } | null>(null);
  const [editPct, setEditPct] = useState<{ sublinea: SublineaId; desde: string; valores: Record<string, number> } | null>(null);
  const [editColchon, setEditColchon] = useState<number | null>(null);

  const socios = useMemo(() => store.socios.filter((s) => (s.lineaNegocio ?? 'montada_sound') === 'montada_sound' && s.activo !== false), [store.socios]);
  const r = useMemo(() => calcularReparto({
    year, q, socios, porcentajes, colchon, saldoCaja,
    ingresos: sinCapital(store.ingresos.filter((i) => resolveLinea(i) === 'montada_sound'), store.movimientosSocios),
    generales: store.gastos.filter((g) => resolveLinea(g) === 'montada_sound'),
    gastosEvento: store.gastosEvento,
    movimientos: store.movimientosSocios, asignaciones,
  }), [year, q, socios, porcentajes, colchon, saldoCaja, asignaciones, store.ingresos, store.gastos, store.gastosEvento, store.movimientosSocios]);
  const vigentes = porcentajesVigentes(porcentajes, r.fin);
  const nombre = (id: string) => store.socios.find((s) => s.id === id)?.nombre ?? '¿?';
  const years = [...new Set([actual.year, actual.year - 1, actual.year - 2, ...store.ingresos.map((i) => +i.fechaEvento?.slice(0, 4)).filter(Boolean)])].sort((a, b) => b - a);

  const abrirRegistro = () => { setError(''); setRegistro({ fecha: hoy(), nota: '', importes: Object.fromEntries(r.filas.map((f) => [f.socio.id, f.pendiente])) }); };
  const registrar = async () => {
    if (!registro) return;
    const err = validarRegistro(registro.importes, r.maximo);
    if (err) { setError(err); return; }
    setBusy(true); setError('');
    const hechos: string[] = [];
    try {
      for (const [socioId, cantidad] of Object.entries(registro.importes)) {
        if (!(cantidad > 0)) continue;
        const id = uid(), total = Math.round(cantidad * 100) / 100;
        const ok = await store.addMovimientoSocio({ id, socioId, tipo: 'reparto_beneficio_cobrado', fecha: registro.fecha, cantidad: total, concepto: r.conceptoReparto, observaciones: registro.nota.trim() || undefined, createdAt: new Date().toISOString() });
        if (!ok) throw new Error(`No se pudo registrar el reparto de ${nombre(socioId)}${hechos.length ? `. Sí se registraron: ${hechos.join(', ')}` : ''}.`);
        await guardarAsignaciones(id, repartirPorSublinea(id, total, r.filas.find((f) => f.socio.id === socioId)?.porSublinea, year, q));
        hechos.push(nombre(socioId));
      }
      setRegistro(null);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  };

  const abrirPct = (sublinea: SublineaId) => { setError(''); setEditPct({ sublinea, desde: hoy(), valores: Object.fromEntries(socios.map((s) => [s.id, vigentes[sublinea].get(s.id) ?? 0])) }); };
  const guardarPct = async () => {
    if (!editPct) return;
    const total = Math.round(Object.values(editPct.valores).reduce((a, b) => a + (b || 0), 0) * 100) / 100;
    if (total !== 100) { setError(`Los porcentajes suman ${total} %; tienen que sumar 100 %.`); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editPct.desde)) { setError('Pon la fecha desde la que valen.'); return; }
    setBusy(true); setError('');
    try {
      const filas = Object.entries(editPct.valores).map(([socio_id, porcentaje]) => ({ sublinea: editPct.sublinea, socio_id, porcentaje: porcentaje || 0, desde: editPct.desde }));
      const { error: e } = await supabase.from('reparto_sublineas').upsert(filas, { onConflict: 'sublinea,socio_id,desde' });
      if (e) throw e;
      setPorcentajes((old) => [...old.filter((p) => !(p.sublinea === editPct.sublinea && p.desde === editPct.desde)), ...filas.map((f) => mapPorcentaje(f))]);
      setEditPct(null);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  };
  const guardarColchon = async () => {
    if (editColchon === null || !(editColchon >= 0)) { setError('El colchón no puede ser negativo.'); return; }
    setBusy(true); setError('');
    try {
      const { error: e } = await supabase.from('ajustes_linea').upsert({ linea: 'montada_sound', clave: 'colchon_caja', valor: editColchon, updated_at: new Date().toISOString() });
      if (e) throw e;
      setColchon(editColchon); setEditColchon(null);
    } catch (e) { setError(errorTexto(e)); } finally { setBusy(false); }
  };

  if (cargando) return <p className="text-ink-3 text-[14px]">Cargando reparto del trimestre…</p>;

  return (
    <section className="space-y-4" aria-label="Reparto del trimestre">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em]">Reparto del trimestre</h2>
        <div className="flex flex-wrap gap-2 items-center">
          <Segmented id="trimestre" value={String(q)} onChange={(v) => setQ(Number(v) as Q)} options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `T${n}` }))} />
          <select aria-label="Año" className="input-form w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y}>{y}</option>)}</select>
        </div>
      </div>
      {error && !registro && !editPct && editColchon === null && <div role="alert" className="banner banner-danger">{error}</div>}

      <div className="dash-wrap"><div className="dash">
        <Widget className="d-6" title={`Beneficio ${r.etiqueta}`}>
          <p className={`num text-[30px] font-semibold tracking-[-0.03em] -mt-2 ${r.beneficio < 0 ? 'text-[#c0392b]' : ''}`}>{eur(r.beneficio)}</p>
          <dl className="mt-4 space-y-2 text-[13.5px]">
            {r.sublineas.map((s) => (
              <div key={s.id} className="flex justify-between gap-3"><dt className="flex items-center gap-2"><Dot color={s.color} />{s.label}</dt>
                <dd className="num text-right">{eur(s.beneficio)}<small className="block text-ink-3">ingresos {eur(s.ingresos)} − gastos {eur(s.gastos)}</small></dd></div>
            ))}
          </dl>
          <p className="text-[12px] text-ink-3 mt-3">Ingresos sin IVA de los eventos del trimestre menos sus gastos (en la fecha del evento) y los gastos generales del trimestre (repartidos según los ingresos de cada sublínea). Mismo criterio que Resultados y Panel.</p>
        </Widget>

        <Widget className="d-6" title="Caja y colchón">
          <dl className="space-y-2 text-[14px]">
            <div className="flex justify-between"><dt className="text-ink-3">Saldo de Caja</dt><dd className="num font-semibold">{saldoCaja === null ? 'sin saldos apuntados' : eur(saldoCaja)}</dd></div>
            <div className="flex justify-between items-center"><dt className="text-ink-3">Colchón mínimo</dt><dd className="num flex items-center gap-2">{eur(colchon)}{canEdit && <Btn type="button" variant="ghost" onClick={() => { setError(''); setEditColchon(colchon); }}>Cambiar</Btn>}</dd></div>
            <div className="flex justify-between border-t border-black/5 pt-2"><dt>Máximo repartible</dt><dd className="num font-semibold">{eur(r.maximo)}</dd></div>
            <div className="flex justify-between"><dt>Pendiente de repartir</dt><dd className="num font-semibold">{eur(r.pendienteTotal)}</dd></div>
          </dl>
          {saldoCaja === null ? <div className="banner banner-warn mt-4 text-[13.5px]">Apunta los saldos en Caja para saber cuánto se puede repartir.</div>
            : !r.cabe ? <div className="banner banner-warn mt-4 text-[13.5px]">No hay caja suficiente para repartir todo lo pendiente sin bajar del colchón: como máximo {eur(r.maximo)}.</div> : null}
          {canCreate && <Btn type="button" variant="primary" className="mt-4 w-full" disabled={!(r.pendienteTotal > 0) || !(r.maximo > 0)} onClick={abrirRegistro}>Registrar reparto del trimestre</Btn>}
        </Widget>

        <Widget title="Por socio">
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-[13.5px] min-w-[720px]">
              <thead><tr className="text-ink-3 text-left"><th className="font-normal py-1.5 px-1">Socio</th>{SUBLINEAS.map((s) => <th key={s.id} className="font-normal text-right px-1">{s.label}</th>)}<th className="font-normal text-right px-1">Le toca</th><th className="font-normal text-right px-1">Retirado</th><th className="font-normal text-right px-1" title="Lo que quedó de los trimestres anteriores del año (negativo = retirado de más)">Arrastre</th><th className="font-normal text-right px-1">Pendiente acumulado</th></tr></thead>
              <tbody>{r.filas.map((f) => (
                <tr key={f.socio.id} className="border-t border-black/5">
                  <td className="py-2 px-1 font-medium">{f.socio.nombre}</td>
                  {SUBLINEAS.map((s) => <td key={s.id} className="num text-right px-1">{eur(f.porSublinea[s.id])}<small className="block text-ink-3">{vigentes[s.id].get(f.socio.id) ?? 0} %</small></td>)}
                  <td className="num text-right px-1 font-semibold">{eur(f.corresponde)}</td>
                  <td className="num text-right px-1">{eur(f.retirado)}{f.retiradoPorSublinea.sin > 0 && <small className="block text-ink-3">{eur(f.retiradoPorSublinea.sin)} sin sublínea</small>}</td>
                  <td className={`num text-right px-1 ${f.arrastre < 0 ? 'text-[#c0392b]' : ''}`}>{f.arrastre === 0 ? '—' : eur(f.arrastre)}</td>
                  <td className="num text-right px-1 font-semibold">{f.acumulado < 0 ? <Pill tone="warning">retirado de más {eur(-f.acumulado)}</Pill> : eur(f.acumulado)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Widget>

        <div className="col-span-full"><CobradoPorTrabajo year={year} q={q} /></div>
        <div className="col-span-full"><MarcarGastosSocios /></div>

        <Widget title="Porcentajes por sublínea">
          <div className="grid sm:grid-cols-3 gap-4">
            {SUBLINEAS.map((s) => (
              <div key={s.id} className="rounded-xl border border-black/10 p-3">
                <p className="flex items-center gap-2 font-medium"><Dot color={s.color} />{s.label}{r.sumaPct[s.id] !== 100 && <Pill tone="warning">suma {r.sumaPct[s.id]} %</Pill>}</p>
                <ul className="mt-2 text-[13.5px] space-y-1">{[...vigentes[s.id].entries()].sort((a, b) => b[1] - a[1]).map(([id, p]) => <li key={id} className="flex justify-between"><span>{nombre(id)}</span><span className="num">{p} %</span></li>)}</ul>
                {canEdit && <Btn type="button" variant="ghost" className="mt-2" onClick={() => abrirPct(s.id)}>Cambiar</Btn>}
              </div>
            ))}
          </div>
          <p className="text-[12px] text-ink-3 mt-3">Cada cambio se guarda con su fecha «desde»: los trimestres anteriores siguen usando los porcentajes de entonces.</p>
        </Widget>
      </div></div>

      <Modal isOpen={!!registro} onClose={() => !busy && setRegistro(null)} title={`Registrar reparto ${r.etiqueta}`} size="md">
        {registro && <form onSubmit={(e) => { e.preventDefault(); void registrar(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <fieldset disabled={busy}>
            <FormGroup>
              <Field label="Fecha"><input type="date" className="input-form" value={registro.fecha} onChange={(e) => setRegistro({ ...registro, fecha: e.target.value })} /></Field>
              <Field label="Nota (opcional)"><input className="input-form" value={registro.nota} onChange={(e) => setRegistro({ ...registro, nota: e.target.value })} /></Field>
              {r.filas.map((f) => (
                <Field key={f.socio.id} label={`${f.socio.nombre} (€)`} hint={`Pendiente acumulado: ${eur(f.pendiente)}`}>
                  <NumInput cero value={registro.importes[f.socio.id]} onChange={(v) => setRegistro({ ...registro, importes: { ...registro.importes, [f.socio.id]: v ?? 0 } })} />
                </Field>
              ))}
              <div className="field field-wide text-[13.5px] text-ink-2"><p>Total: <b className="num">{eur(Object.values(registro.importes).reduce((a, b) => a + (b || 0), 0))}</b> · máximo sin bajar del colchón: <span className="num">{eur(r.maximo)}</span></p></div>
            </FormGroup>
          </fieldset>
          <p className="text-[12.5px] text-ink-3 mt-2">Se crea un movimiento «{r.conceptoReparto}» por socio, asignado a {r.etiqueta} y repartido entre sublíneas según lo que le toca en cada una. Después puedes cambiarlo en el histórico.</p>
          <div className="sheet-actions">
            <Btn type="button" size="lg" disabled={busy} onClick={() => setRegistro(null)}>Cancelar</Btn>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Registrando…' : 'Registrar'}</Btn>
          </div>
        </form>}
      </Modal>

      <Modal isOpen={!!editPct} onClose={() => !busy && setEditPct(null)} title={editPct ? `Porcentajes · ${labelSublinea(editPct.sublinea)}` : ''} size="md">
        {editPct && <form onSubmit={(e) => { e.preventDefault(); void guardarPct(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <fieldset disabled={busy}>
            <FormGroup>
              <Field label="Valen desde" wide hint="Los trimestres anteriores a esta fecha no cambian"><input type="date" className="input-form" value={editPct.desde} onChange={(e) => setEditPct({ ...editPct, desde: e.target.value })} /></Field>
              {socios.map((s) => (
                <Field key={s.id} label={`${s.nombre} (%)`}><NumInput cero step="1" value={editPct.valores[s.id]} onChange={(v) => setEditPct({ ...editPct, valores: { ...editPct.valores, [s.id]: v ?? 0 } })} /></Field>
              ))}
              <div className="field field-wide text-[13.5px]"><p>Suma: <b className="num">{Math.round(Object.values(editPct.valores).reduce((a, b) => a + (b || 0), 0) * 100) / 100} %</b> (tiene que ser 100 %)</p></div>
            </FormGroup>
          </fieldset>
          <div className="sheet-actions">
            <Btn type="button" size="lg" disabled={busy} onClick={() => setEditPct(null)}>Cancelar</Btn>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>Guardar</Btn>
          </div>
        </form>}
      </Modal>

      <Modal isOpen={editColchon !== null} onClose={() => !busy && setEditColchon(null)} title="Colchón mínimo de caja" size="sm">
        {editColchon !== null && <form onSubmit={(e) => { e.preventDefault(); void guardarColchon(); }}>
          {error && <div role="alert" className="banner banner-danger mb-3">{error}</div>}
          <Field label="Colchón (€)" hint="Lo que siempre debe quedar en caja"><NumInput cero value={editColchon} onChange={(v) => setEditColchon(v ?? 0)} /></Field>
          <div className="sheet-actions">
            <Btn type="button" size="lg" disabled={busy} onClick={() => setEditColchon(null)}>Cancelar</Btn>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>Guardar</Btn>
          </div>
        </form>}
      </Modal>
    </section>
  );
}
