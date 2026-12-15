import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Widget, Money, Dot } from '../../components/kit';
import { FiltroSublineas } from '../../components/kit/Sublineas';
import { DateGlyph } from '../../components/ingresos/IngresosViews';
import { ListaAvisos } from '../../components/avisos/ListaAvisos';
import { useAvisosMontada } from '../../hooks/useAvisosMontada';
import { useStore } from '../../store/useStore';
import { supabase } from '../../lib/supabase';
import { resolveLinea } from '../../config/resolveLinea';
import { pendienteDe } from '../../lib/contabilidad';
import { sinCapital } from '../../lib/aportaciones';
import { resultadosPorSublinea, type FiltroSublinea } from '../../lib/sublineas';
import { estadoCaja, mapCuenta, mapSaldo, diasEntre, type CuentaCaja, type SaldoCaja, type RawCuenta, type RawSaldo } from '../../lib/caja';
import { CLAVE_DEUDA, calcularReparto, leerDeuda, mapAsignacion, mapPorcentaje, trimestre, trimestreDe, type AsignacionReparto, type PorcentajeSublinea, type RawAsignacion, type RawPorcentaje } from '../../lib/repartoTrimestre';
import { gastoEventoConIVA } from '../../lib/ingresoRentabilidad';

const m = '/lineas/montada-sound';
const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' } as Intl.NumberFormatOptions);
const hoyISO = () => new Date().toISOString().slice(0, 10);
const masDias = (iso: string, d: number) => { const t = new Date(`${iso}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
const masMeses = (iso: string, n: number) => { const t = new Date(`${iso}T12:00:00Z`); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 10); };
const fechaCorta = (iso: string) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(y, mo - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); };

/** Panel de La Montada: lo primero que se ve al entrar. */
export function MontadaPanel() {
  const store = useStore();
  const avisos = useAvisosMontada();
  const hoy = hoyISO();
  const [sub, setSub] = useState<FiltroSublinea>('todas');
  const [cuentas, setCuentas] = useState<CuentaCaja[]>([]);
  const [saldos, setSaldos] = useState<SaldoCaja[]>([]);
  const [porcentajes, setPorcentajes] = useState<PorcentajeSublinea[]>([]);
  const [asignaciones, setAsignaciones] = useState<AsignacionReparto[]>([]);
  const [colchon, setColchon] = useState(5000);
  const [deuda, setDeuda] = useState<number | null>(null);

  useEffect(() => {
    let vivo = true;
    void Promise.all([
      supabase.from('cuentas_caja').select('*').eq('linea', 'montada_sound').order('orden'),
      supabase.from('saldos_caja').select('*'),
      supabase.from('reparto_sublineas').select('sublinea,socio_id,porcentaje,desde'),
      supabase.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', 'colchon_caja').maybeSingle(),
      supabase.from('reparto_asignaciones').select('movimiento_id,anio,trimestre,sublinea,importe'),
      supabase.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', CLAVE_DEUDA).maybeSingle(),
    ]).then(([c, s, p, a, ra, de]) => {
      if (!vivo) return;
      setCuentas((c.data ?? []).map((r) => mapCuenta(r as RawCuenta)));
      setSaldos((s.data ?? []).map((r) => mapSaldo(r as RawSaldo)));
      setPorcentajes((p.data ?? []).map((r) => mapPorcentaje(r as RawPorcentaje)));
      setAsignaciones((ra.data ?? []).map((r) => mapAsignacion(r as RawAsignacion)));
      setDeuda(leerDeuda(de.data?.valor));
      if (a.data && Number.isFinite(Number(a.data.valor))) setColchon(Number(a.data.valor));
    });
    return () => { vivo = false; };
  }, []);

  const d = useMemo(() => {
    const activo = (i: { estadoPago: string }) => i.estadoPago !== 'cancelado' && i.estadoPago !== 'presupuesto';
    const ingresos = sinCapital(store.ingresos.filter((i) => resolveLinea(i) === 'montada_sound' && activo(i)), store.movimientosSocios);
    const ids = new Set(ingresos.map((i) => i.id));
    const generales = store.gastos.filter((g) => resolveLinea(g) === 'montada_sound');
    const gastosEvento = store.gastosEvento.filter((g) => ids.has(g.ingresoId));
    const caja = estadoCaja(cuentas, saldos, hoy);

    let vencido = 0, futuro = 0, nVencido = 0, nFuturo = 0;
    for (const i of ingresos) { const p = pendienteDe(i); if (p <= 0.01) continue; if (i.fechaEvento.slice(0, 10) < hoy) { vencido += p; nVencido++; } else { futuro += p; nFuturo++; } }

    const pendG = generales.filter((g) => g.estadoPago === 'pendiente'), pendE = gastosEvento.filter((g) => g.estadoPago === 'pendiente');
    const porPagar = pendG.reduce((a, g) => a + g.total, 0) + pendE.reduce((a, g) => a + gastoEventoConIVA(g), 0);

    const t = trimestreDe(hoy), tq = trimestre(t.year, t.q);
    const beneficio = (desde: string, hasta: string) => {
      const en = (x: string) => x.slice(0, 10) >= desde && x.slice(0, 10) <= hasta;
      const ing = ingresos.filter((i) => en(i.fechaEvento)), idsP = new Set(ing.map((i) => i.id));
      const r = resultadosPorSublinea(ing, generales.filter((g) => en(g.fecha)), gastosEvento.filter((g) => idsP.has(g.ingresoId)));
      return sub === 'todas' ? r.reduce((a, s) => a + s.beneficio, 0) : r.find((s) => s.id === sub)!.beneficio;
    };

    const fin12 = masMeses(hoy, 12);
    const cartera = ingresos.filter((i) => i.fechaEvento.slice(0, 10) > hoy && i.fechaEvento.slice(0, 10) <= fin12);
    const proximos = ingresos.filter((i) => i.fechaEvento.slice(0, 10) >= hoy && i.fechaEvento.slice(0, 10) <= masDias(hoy, 14)).sort((a, b) => a.fechaEvento.localeCompare(b.fechaEvento));

    const reparto = calcularReparto({
      year: t.year, q: t.q, ingresos, generales, gastosEvento: store.gastosEvento, porcentajes, colchon, deuda,
      socios: store.socios.filter((s) => (s.lineaNegocio ?? 'montada_sound') === 'montada_sound'),
      movimientos: store.movimientosSocios, saldoCaja: saldos.length ? caja.total : null, asignaciones,
    });

    return {
      caja, vencido, futuro, nVencido, nFuturo, porPagar, nPorPagar: pendG.length + pendE.length,
      trimestre: tq.etiqueta, benT: beneficio(tq.inicio, tq.fin), benA: beneficio(`${t.year}-01-01`, `${t.year}-12-31`), anio: t.year,
      cartera: { n: cartera.length, base: cartera.reduce((a, i) => a + i.baseImponible, 0) }, proximos, reparto,
    };
  }, [store.ingresos, store.gastos, store.gastosEvento, store.movimientosSocios, store.socios, cuentas, saldos, porcentajes, asignaciones, colchon, deuda, sub, hoy]);

  const tarjeta = 'd-4 flex flex-col';
  const ir = (to: string, texto: string) => <Link to={to} className="mt-auto pt-3 text-[13px] text-ink-3 hover:underline">{texto} →</Link>;

  return (
    <div>
      <PageHeader title="Panel" />
      <div className="dash-wrap"><div className="dash">
        <Widget className={tarjeta} title="Dinero en banco" delay={0.02}>
          <p className="num text-[30px] font-semibold tracking-[-0.03em] -mt-2"><Money value={d.caja.total} /></p>
          <p className="text-[12.5px] text-ink-3">{d.caja.ultimoApunte ? `Último saldo: ${fechaCorta(d.caja.ultimoApunte)} (${diasEntre(d.caja.ultimoApunte, hoy) === 0 ? 'hoy' : `hace ${diasEntre(d.caja.ultimoApunte, hoy)} días`})` : 'Sin saldos apuntados'}</p>
          <dl className="mt-3 space-y-1 text-[13.5px]">{d.caja.filas.map((f) => (
            <div key={f.cuenta.id} className="flex justify-between gap-3"><dt>{f.cuenta.nombre}{f.desactualizada && <span className="text-[#a15c00]"> · {f.ultimo ? `${f.dias} días` : 'sin saldo'}</span>}</dt><dd className="num">{f.ultimo ? eur(f.ultimo.importe) : '—'}</dd></div>
          ))}</dl>
          {ir(`${m}/caja`, 'Caja')}
        </Widget>

        <Widget className={tarjeta} title="Por cobrar" delay={0.04}>
          <p className="num text-[30px] font-semibold tracking-[-0.03em] -mt-2"><Money value={d.vencido + d.futuro} /></p>
          <dl className="mt-3 space-y-1 text-[13.5px]">
            <div className="flex justify-between"><dt className={d.vencido > 0 ? 'text-[#c0392b]' : ''}>Vencido · {d.nVencido} eventos</dt><dd className={`num ${d.vencido > 0 ? 'text-[#c0392b] font-semibold' : ''}`}>{eur(d.vencido)}</dd></div>
            <div className="flex justify-between"><dt>Futuro · {d.nFuturo} eventos</dt><dd className="num">{eur(d.futuro)}</dd></div>
          </dl>
          {ir(`${m}/pagos`, 'Cobros')}
        </Widget>

        <Widget className={tarjeta} title="Por pagar" delay={0.06}>
          <p className="num text-[30px] font-semibold tracking-[-0.03em] -mt-2"><Money value={d.porPagar} /></p>
          <p className="text-[13.5px] text-ink-3 mt-1">{d.nPorPagar} gastos pendientes de pago (con IVA)</p>
          {ir(`${m}/movimientos`, 'Pendientes en Movimientos')}
        </Widget>

        <Widget className={tarjeta} title="Beneficio sin IVA" delay={0.08}>
          <div className="-mt-1 mb-3 overflow-x-auto"><FiltroSublineas value={sub} onChange={setSub} /></div>
          <dl className="space-y-2 text-[13.5px]">
            <div className="flex justify-between items-baseline"><dt>Trimestre ({d.trimestre})</dt><dd className={`num text-[22px] font-semibold ${d.benT < 0 ? 'text-[#c0392b]' : ''}`}>{eur(d.benT)}</dd></div>
            <div className="flex justify-between items-baseline"><dt>Año {d.anio}</dt><dd className={`num text-[17px] font-semibold ${d.benA < 0 ? 'text-[#c0392b]' : ''}`}>{eur(d.benA)}</dd></div>
          </dl>
          <p className="text-[11.5px] text-ink-3 mt-2">Gastos de evento en la fecha del evento, como en Resultados y Reparto.</p>
          {ir(`${m}/resultados`, 'Resultados')}
        </Widget>

        <Widget className={tarjeta} title="Cartera · próximos 12 meses" delay={0.1}>
          <p className="num text-[30px] font-semibold tracking-[-0.03em] -mt-2"><Money value={d.cartera.base} /></p>
          <p className="text-[13.5px] text-ink-3 mt-1">{d.cartera.n} eventos vendidos, sin IVA</p>
          {ir(`${m}/eventos`, 'Eventos')}
        </Widget>

        <Widget className={tarjeta} title={`Reparto pendiente · ${d.trimestre}`} delay={0.12}>
          {d.reparto.sinReparto ? <><p className="num text-[30px] font-semibold tracking-[-0.03em] -mt-2"><Money value={0} /></p><p className="text-[13.5px] text-ink-3 mt-1">En {d.anio} no hay reparto. El beneficio del trimestre, {eur(d.reparto.aDeuda)}, va a la deuda.</p></> : d.reparto.filas.length === 0 ? <p className="text-[13.5px] text-ink-3">Sin porcentajes configurados.</p> : (
            <dl className="space-y-1 text-[13.5px]">{d.reparto.filas.map((f) => (
              <div key={f.socio.id} className="flex justify-between gap-3"><dt>{f.socio.nombre}</dt><dd className="num font-semibold">{eur(f.pendiente)}</dd></div>
            ))}</dl>
          )}
          {!d.reparto.sinReparto && <p className="text-[12.5px] text-ink-3 mt-2">Máximo repartible con el colchón: <span className="num">{eur(d.reparto.maximo)}</span></p>}
          {ir(`${m}/reparto-socios`, 'Reparto')}
        </Widget>

        <Widget className="d-6" title="Próximos 14 días" delay={0.14}>
          {d.proximos.length === 0 ? <p className="text-[14px] text-ink-3">Sin eventos en los próximos 14 días.</p> : d.proximos.map((i) => (
            <Link key={i.id} to={`${m}/eventos?abrir=${encodeURIComponent(i.id)}`} className="activity-row">
              <DateGlyph date={i.fechaEvento} />
              <span className="list-main"><b>{i.concepto}</b><small>{i.cliente} · {i.tipoEvento}</small></span>
              <span className="num text-[13.5px]">{eur(i.baseImponible)}</span>
            </Link>
          ))}
        </Widget>

        <Widget className="d-6" title={`Avisos${avisos.length ? ` · ${avisos.length}` : ''}`} delay={0.16}>
          <ListaAvisos avisos={avisos} max={2} />
        </Widget>
      </div></div>
      <p className="text-[12px] text-ink-3 mt-4 flex items-center gap-2"><Dot color="#d99a00" />Las aportaciones de capital de los socios no cuentan como ingresos ni como cartera.</p>
    </div>
  );
}
