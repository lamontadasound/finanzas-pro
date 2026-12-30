import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, YearStepper, Widget, Metric, Money, Dot } from '../../components/kit';
import { GlowCard, DotMatrix, StripedBars, TickGauge } from '../../components/kit/dash';
import { dashListas } from '../../components/kit/dashData';
import { defaultYear } from '../../components/kit/utils';
import { FiltroSublineas, DesgloseSublineas } from '../../components/kit/Sublineas';
import { DateGlyph } from '../../components/ingresos/IngresosViews';
import { ListaAvisos } from '../../components/avisos/ListaAvisos';
import { useAvisosMontada } from '../../hooks/useAvisosMontada';
import { useCajaMontada } from '../../hooks/useCajaMontada';
import { useStore } from '../../store/useStore';
import { supabase } from '../../lib/supabase';
import { resolveLinea } from '../../config/resolveLinea';
import { cobradoDe, pendienteDe } from '../../lib/contabilidad';
import { sinCapital } from '../../lib/aportaciones';
import { labelSublinea, resultadosPorSublinea, sublineaDeIngreso, type FiltroSublinea } from '../../lib/sublineas';
import { CLAVE_DEUDA, calcularReparto, leerDeuda, mapAsignacion, mapPorcentaje, trimestre, trimestreDe, type AsignacionReparto, type PorcentajeSublinea, type RawAsignacion, type RawPorcentaje } from '../../lib/repartoTrimestre';
import { gastoEventoSinIVA } from '../../lib/ingresoRentabilidad';
import { aPagarGasto, aPagarGastoEvento } from '../../lib/pagoGasto';
import { cajaDeSublinea } from '../../lib/caja';
import { fmtShort, getAvailableYears } from '../../utils/helpers';

const m = '/lineas/montada-sound';
const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' } as Intl.NumberFormatOptions);
const eur2 = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const hoyISO = () => new Date().toISOString().slice(0, 10);
const enUnAnio = (iso: string) => `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`;
const fechaCorta = (iso: string) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(y, mo - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); };
const yearOf = (d?: string) => (d ? Number(d.slice(0, 4)) : NaN);
const monthOf = (d?: string) => (d ? Number(d.slice(5, 7)) - 1 : -1);
const suma = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

/** Tarjeta de color del panel: título, cifra grande, detalle y enlace. */
function Tarjeta({ color, titulo, valor, a, enlace, delay, cents, children }: { cents?: boolean; color: string; titulo: string; valor: number; a: string; enlace: string; delay: number; children?: ReactNode }) {
  return (
    <Widget className="d-color flex flex-col" delay={delay} style={{ '--c': color } as CSSProperties}>
      <p className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: `color-mix(in srgb, ${color} 75%, #000)` }}><Dot color={color} />{titulo}</p>
      <p className="num text-[32px] font-semibold tracking-[-0.03em] mt-1"><Money value={valor} cents={cents} /></p>
      <div className="mt-2 text-[13.5px] space-y-1">{children}</div>
      <Link to={a} className="mt-auto pt-3 text-[13px] text-ink-2 hover:underline">{enlace} →</Link>
    </Widget>
  );
}
const Linea = ({ k, v, rojo }: { k: ReactNode; v: ReactNode; rojo?: boolean }) => (
  <div className={`flex justify-between gap-3 ${rojo ? 'text-[#c0392b] font-semibold' : ''}`}><span>{k}</span><span className="num">{v}</span></div>
);

/**
 * Panel de La Montada: todo en una página. El filtro de arriba (todas, audiovisual, casino,
 * instalaciones) cambia todas las cifras, también la caja, salvo el reparto, que es de la empresa entera.
 * Beneficio = ingresos sin IVA − gastos generales − coste de eventos, como en Resultados.
 */
export function MontadaPanel() {
  const store = useStore();
  const avisos = useAvisosMontada();
  const hoy = hoyISO();
  const [sub, setSub] = useState<FiltroSublinea>('todas');
  const cajaM = useCajaMontada();
  const [porcentajes, setPorcentajes] = useState<PorcentajeSublinea[]>([]);
  const [asignaciones, setAsignaciones] = useState<AsignacionReparto[]>([]);
  const [colchon, setColchon] = useState(5000);
  const [deuda, setDeuda] = useState<number | null>(null);

  useEffect(() => {
    let vivo = true;
    void Promise.all([
      supabase.from('reparto_sublineas').select('sublinea,socio_id,porcentaje,desde'),
      supabase.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', 'colchon_caja').maybeSingle(),
      supabase.from('reparto_asignaciones').select('movimiento_id,anio,trimestre,sublinea,importe'),
      supabase.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', CLAVE_DEUDA).maybeSingle(),
    ]).then(([p, a, ra, de]) => {
      if (!vivo) return;
      setPorcentajes((p.data ?? []).map((r) => mapPorcentaje(r as RawPorcentaje)));
      setAsignaciones((ra.data ?? []).map((r) => mapAsignacion(r as RawAsignacion)));
      setDeuda(leerDeuda(de.data?.valor));
      if (a.data && Number.isFinite(Number(a.data.valor))) setColchon(Number(a.data.valor));
    });
    return () => { vivo = false; };
  }, []);

  // Datos de La Montada, sin las aportaciones de capital de los socios (no son ventas).
  const datos = useMemo(() => {
    const ingresos = sinCapital(store.ingresos.filter((i) => resolveLinea(i) === 'montada_sound' && i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto'), store.movimientosSocios);
    const ids = new Set(ingresos.map((i) => i.id));
    return { ingresos, generales: store.gastos.filter((g) => resolveLinea(g) === 'montada_sound'), gastosEvento: store.gastosEvento.filter((g) => ids.has(g.ingresoId)) };
  }, [store.ingresos, store.gastos, store.gastosEvento, store.movimientosSocios]);
  const years = useMemo(() => getAvailableYears([...datos.ingresos, ...datos.generales]), [datos]);
  const [year, setYear] = useState(() => defaultYear(years));

  /** Lo de hoy: no depende del año elegido. */
  const ahora = useMemo(() => {
    const deSub = sub === 'todas' ? datos.ingresos : datos.ingresos.filter((i) => sublineaDeIngreso(i) === sub);
    const ids = new Set(deSub.map((i) => i.id));
    const pend = deSub.filter((i) => pendienteDe(i) > 0.01);
    const vencidos = pend.filter((i) => i.fechaEvento.slice(0, 10) < hoy), futuros = pend.filter((i) => i.fechaEvento.slice(0, 10) >= hoy);
    const pagarEventos = datos.gastosEvento.filter((g) => g.estadoPago === 'pendiente' && ids.has(g.ingresoId));
    // Los gastos generales se pagan con el dinero de Audiovisual.
    const pagarGenerales = sub === 'todas' || sub === 'principal' ? datos.generales.filter((g) => g.estadoPago === 'pendiente') : [];
    const cartera = deSub.filter((i) => i.fechaEvento.slice(0, 10) > hoy && i.fechaEvento.slice(0, 10) <= enUnAnio(hoy));
    return {
      vencido: suma(vencidos, pendienteDe), nVencido: vencidos.length, futuro: suma(futuros, pendienteDe), nFuturo: futuros.length,
      pagarEventos: suma(pagarEventos, aPagarGastoEvento), nPagarEventos: pagarEventos.length, pagarGenerales: suma(pagarGenerales, aPagarGasto), nPagarGenerales: pagarGenerales.length,
      cartera: suma(cartera, (i) => i.baseImponible), nCartera: cartera.length,
      proximos: dashListas(deSub, [], [], []).proximos,
      porCobrar: [...pend].sort((a, b) => a.fechaEvento.localeCompare(b.fechaEvento)).slice(0, 4),
    };
  }, [datos, sub, hoy]);

  const a = useMemo(() => {
    const ingAnio = datos.ingresos.filter((i) => yearOf(i.fechaEvento) === year);
    const gas = datos.generales.filter((g) => yearOf(g.fecha) === year);
    const idsAnio = new Set(ingAnio.map((i) => i.id));
    const porSublinea = resultadosPorSublinea(ingAnio, gas, datos.gastosEvento.filter((g) => idsAnio.has(g.ingresoId)));
    const ing = sub === 'todas' ? ingAnio : ingAnio.filter((i) => sublineaDeIngreso(i) === sub);
    const ids = new Set(ing.map((i) => i.id));
    const gev = datos.gastosEvento.filter((g) => ids.has(g.ingresoId));
    const sinIva = suma(ing, (i) => i.baseImponible), conIva = suma(ing, (i) => i.total);
    const totalGen = suma(gas, (g) => g.baseImponible);
    // Con una sublínea elegida, solo su parte de los gastos generales.
    const generales = sub === 'todas' ? totalGen : porSublinea.find((x) => x.id === sub)!.generales;
    const cuotaGen = sub === 'todas' ? 1 : totalGen > 0 ? generales / totalGen : 0;
    const costeEventos = suma(gev, gastoEventoSinIVA), beneficio = sinIva - generales - costeEventos;
    const meses = Array.from({ length: 12 }, () => ({ cobrado: 0, pendiente: 0 }));
    for (const i of ing) { const mo = monthOf(i.fechaEvento); if (mo < 0) continue; meses[mo].cobrado += cobradoDe(i); meses[mo].pendiente += pendienteDe(i); }
    return {
      porSublinea, sinIva, conIva, generales, costeEventos, beneficio, meses, eventos: ing.length,
      categorias: dashListas([], [], gas, gev).categorias, cobrado: suma(ing, cobradoDe), pendiente: suma(ing, pendienteDe),
      ivaRecuperado: suma(gas, (g) => g.importeIVA ?? 0) * cuotaGen + suma(gev, (g) => g.importeIVA ?? 0),
      margen: sinIva > 0 ? Math.round((beneficio / sinIva) * 100) : 0, ticket: ing.length ? sinIva / ing.length : 0,
    };
  }, [datos, year, sub]);

  const t = trimestreDe(hoy), tq = trimestre(t.year, t.q);
  const benT = useMemo(() => {
    const en = (x: string) => x.slice(0, 10) >= tq.inicio && x.slice(0, 10) <= tq.fin;
    const ing = datos.ingresos.filter((i) => en(i.fechaEvento)), ids = new Set(ing.map((i) => i.id));
    const r = resultadosPorSublinea(ing, datos.generales.filter((g) => en(g.fecha)), datos.gastosEvento.filter((g) => ids.has(g.ingresoId)));
    return sub === 'todas' ? suma(r, (s) => s.beneficio) : r.find((s) => s.id === sub)!.beneficio;
  }, [datos, sub, tq.inicio, tq.fin]);
  const reparto = useMemo(() => calcularReparto({
    year: t.year, q: t.q, ingresos: datos.ingresos, generales: datos.generales, gastosEvento: store.gastosEvento, porcentajes, colchon, deuda,
    socios: store.socios.filter((s) => (s.lineaNegocio ?? 'montada_sound') === 'montada_sound'),
    movimientos: store.movimientosSocios, saldoCaja: cajaM.saldoCaja, asignaciones,
  }), [t.year, t.q, datos, store.gastosEvento, store.socios, store.movimientosSocios, porcentajes, colchon, deuda, cajaM.saldoCaja, asignaciones]);

  const caja = cajaDeSublinea(cajaM.est, sub);
  // Lo comprado para el casino (Inversiones con apartado Casino), con IVA.
  const inversion = useMemo(() => (sub !== 'casino' ? null : store.equipo.filter((e) => e.area === 'montada' && e.sublinea === 'casino').map((e) => ({ id: e.id, nombre: e.nombre, total: e.total * (e.cantidad ?? 1) })).sort((x, y) => y.total - x.total)), [store.equipo, sub]);

  return (
    <div>
      <PageHeader title="Panel"><YearStepper year={year} years={years} onChange={setYear} /></PageHeader>
      <div className="mb-4"><FiltroSublineas value={sub} onChange={setSub} /></div>

      <div className="dash-wrap"><div className="dash">
        <Tarjeta color="#d99a00" titulo={sub === 'todas' ? 'Caja' : `Caja · ${labelSublinea(sub)}`} cents valor={caja.total} a={`${m}/caja`} enlace="Caja y movimientos" delay={0.02}>
          {caja.filas.map((f) => <Linea key={f.cuenta.id} k={<>{f.cuenta.nombre}{f.desactualizada && <span className="text-[#a15c00]"> · {f.ultimo ? `${f.dias} días sin comprobar` : 'sin saldo'}</span>}</>} v={f.calculado !== null ? eur2(f.calculado) : '—'} />)}
          {caja.ultimoApunte && <p className="text-[12.5px] text-ink-3">Último saldo real: {fechaCorta(caja.ultimoApunte)}</p>}
          {caja.descuadres.length > 0 && <p className="text-[12.5px] text-[#a15c00]">Descuadre de más de 50 € en {caja.descuadres.join(', ')}.</p>}
          {caja.sinCuenta.length > 0 && <p className="text-[12.5px] text-[#a15c00]">{caja.sinCuenta.length} movimientos sin cuenta.</p>}
        </Tarjeta>
        <Tarjeta color="#1f9d55" titulo="Por cobrar" valor={ahora.vencido + ahora.futuro} a={`${m}/pagos`} enlace="Cobros" delay={0.04}>
          <Linea k={`Vencido · ${ahora.nVencido} eventos`} v={eur(ahora.vencido)} rojo={ahora.vencido > 0} />
          <Linea k={`Futuro · ${ahora.nFuturo} eventos`} v={eur(ahora.futuro)} />
        </Tarjeta>
        <Tarjeta color="#e0483d" titulo="Por pagar" valor={ahora.pagarEventos + ahora.pagarGenerales} a={`${m}/movimientos`} enlace="Pendientes" delay={0.06}>
          <Linea k={`De eventos · ${ahora.nPagarEventos}`} v={eur(ahora.pagarEventos)} />
          {(sub === 'todas' || sub === 'principal') && <Linea k={`Generales · ${ahora.nPagarGenerales}`} v={eur(ahora.pagarGenerales)} />}
        </Tarjeta>
        <Tarjeta color="#2f6fd0" titulo="Cartera · próximos 12 meses" valor={ahora.cartera} a={`${m}/eventos`} enlace="Eventos" delay={0.08}>
          <p>{ahora.nCartera} eventos vendidos, sin IVA</p>
        </Tarjeta>

        {inversion && <Widget title="Inversión" delay={0.09} action={<Link to={`${m}/inversiones`} className="text-[13px] text-ink-3 hover:underline">Inversiones →</Link>}>
          {inversion.length === 0 ? <p className="text-ink-3 text-[14px]">Todavía no hay compras del casino apuntadas.</p> : <>
            <p className="num text-[30px] font-semibold tracking-[-0.03em] -mt-2 mb-2"><Money value={suma(inversion, (x) => x.total)} cents /></p>
            <div className="space-y-1 text-[13.5px]">{inversion.slice(0, 5).map((x) => <Linea key={x.id} k={x.nombre} v={eur2(x.total)} />)}</div>
            {inversion.length > 5 && <p className="text-[12.5px] text-ink-3 mt-1">y {inversion.length - 5} más, con IVA</p>}
          </>}
        </Widget>}
        <GlowCard className="d-6" delay={0.1} serie={a.meses.map((x) => x.cobrado + x.pendiente)}>
          <p className="text-[13px] opacity-70">Ingresos sin IVA · {year}{sub !== 'todas' && ` · ${labelSublinea(sub)}`}</p>
          <p className="hero-value mt-4"><Money value={a.sinIva} /></p>
          <p className="mt-2 text-[14px] opacity-70"><Money value={a.conIva} /> con IVA</p>
          <div className="mt-auto pt-6 flex flex-wrap gap-x-8 gap-y-3 text-[13px]">
            <span><span className="opacity-60 block">Beneficio {year}</span><b className="num text-[19px]"><Money value={a.beneficio} /></b></span>
            <span><span className="opacity-60 block">Margen</span><b className="num text-[19px]">{a.margen}%</b></span>
            <span><span className="opacity-60 block">Beneficio {tq.etiqueta}</span><b className="num text-[19px]"><Money value={benT} /></b></span>
          </div>
        </GlowCard>
        <Widget className="d-6" title={`Gastos por categoría · ${year}`} delay={0.12}>
          <p className="num text-[30px] font-semibold tracking-[-0.03em] -mt-2 mb-4"><Money value={a.generales + a.costeEventos} /></p>
          {a.categorias.length ? <DotMatrix rows={a.categorias} /> : <p className="text-ink-3 text-[14px]">Sin gastos en {year}.</p>}
        </Widget>

        <Widget className="d-9" title="Ingresos por mes" delay={0.14} action={
          <span className="flex gap-3 text-[12.5px] text-ink-2">
            <span className="flex items-center gap-1.5"><Dot color="#16171c" />Cobrado</span>
            <span className="flex items-center gap-1.5"><Dot color="color-mix(in srgb, var(--tint-b) 55%, #fff)" />Por cobrar</span>
          </span>
        }><StripedBars year={year} data={a.meses} /></Widget>
        <Widget className="d-3 flex flex-col" title={`Cobrado · ${year}`} delay={0.16}>
          <TickGauge percent={a.conIva > 0 ? Math.round((a.cobrado / a.conIva) * 100) : 0} label="del total" />
          <div className="mt-auto pt-4 space-y-2 text-[13.5px]"><Linea k="Cobrado" v={eur(a.cobrado)} /><Linea k="Pendiente" v={eur(a.pendiente)} /></div>
        </Widget>

        <Metric className="d-half" label="Gastos generales" value={a.generales} delay={0.18} />
        <Metric className="d-half" label="Coste de eventos" value={a.costeEventos} delay={0.19} />
        <Metric className="d-half" label="Eventos" value={a.eventos} kind="count" delay={0.2} foot={a.eventos ? <>Ticket medio <Money value={a.ticket} /></> : null} />
        <Metric className="d-half" label="IVA recuperado" value={a.ivaRecuperado} delay={0.21} />

        <DesgloseSublineas className="d-6" filas={a.porSublinea} marcada={sub} delay={0.22} />
        <Widget className="d-6 flex flex-col" title={`Reparto · ${tq.etiqueta} · toda La Montada`} delay={0.23}>
          {reparto.sinReparto ? <p className="text-[14px]">En {t.year} no hay reparto. El beneficio del trimestre, <b className="num">{eur(reparto.aDeuda)}</b>, va a la deuda.</p>
            : reparto.filas.length === 0 ? <p className="text-[13.5px] text-ink-3">Sin porcentajes configurados.</p>
              : <div className="space-y-1 text-[13.5px]">{reparto.filas.map((f) => <Linea key={f.socio.id} k={f.socio.nombre} v={eur(f.pendiente)} />)}
                <p className="text-[12.5px] text-ink-3 pt-1">Máximo repartible con el colchón: <span className="num">{eur(reparto.maximo)}</span></p></div>}
          <Link to={`${m}/reparto-socios`} className="mt-auto pt-3 text-[13px] text-ink-3 hover:underline">Reparto →</Link>
        </Widget>

        <Widget className="d-6" title="Próximos eventos" delay={0.24}>
          {ahora.proximos.length === 0 ? <p className="text-ink-3 text-[14px]">Sin eventos próximos.</p> : ahora.proximos.map((i) => (
            <Link key={i.id} to={`${m}/eventos?abrir=${encodeURIComponent(i.id)}`} className="activity-row">
              <DateGlyph date={i.fechaEvento} /><span className="list-main"><b>{i.concepto}</b><small>{i.cliente}</small></span>
              <span className="num font-semibold text-[14.5px]">{fmtShort(i.baseImponible)}</span>
            </Link>
          ))}
        </Widget>
        <Widget className="d-6" title="Por cobrar, lo más antiguo" delay={0.25}>
          {ahora.porCobrar.length === 0 ? <p className="text-ink-3 text-[14px]">Todo cobrado.</p> : ahora.porCobrar.map((i) => (
            <Link key={i.id} to={`${m}/eventos?abrir=${encodeURIComponent(i.id)}`} className="activity-row">
              <DateGlyph date={i.fechaEvento} /><span className="list-main"><b>{i.cliente}</b><small>{i.concepto}</small></span>
              <span className="num font-semibold text-[14.5px] text-[#c26a00]">{fmtShort(pendienteDe(i))}</span>
            </Link>
          ))}
        </Widget>

        {avisos.length > 0 && <Widget title={`Avisos · ${avisos.length}`} delay={0.26}><ListaAvisos avisos={avisos} max={2} /></Widget>}
      </div></div>
    </div>
  );
}
