import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../store/useStore';
import { CLAVE_CAJA_DESDE, cajaCalculada, leerFecha, mapCuenta, mapSaldo, ordenarSaldos, type CuentaCaja, type RawCuenta, type RawSaldo, type SaldoCaja } from '../lib/caja';
import { movimientosMontada } from '../lib/movimientos';

const hoyISO = () => new Date().toISOString().slice(0, 10);

/** Caja de La Montada calculada con los movimientos de la app (Caja, Panel y Reparto usan esta misma). */
export function useCajaMontada() {
  const store = useStore();
  const [cuentas, setCuentas] = useState<CuentaCaja[]>([]);
  const [saldos, setSaldos] = useState<SaldoCaja[]>([]);
  const [desde, setDesde] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    const [c, s, a] = await Promise.all([
      supabase.from('cuentas_caja').select('*').eq('linea', 'montada_sound').order('orden'),
      supabase.from('saldos_caja').select('*').order('fecha', { ascending: false }),
      supabase.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', CLAVE_CAJA_DESDE).maybeSingle(),
    ]);
    const err = c.error ?? s.error ?? a.error;
    if (err) setError(err.message);
    setCuentas((c.data ?? []).map((r) => mapCuenta(r as RawCuenta)));
    setSaldos(ordenarSaldos((s.data ?? []).map((r) => mapSaldo(r as RawSaldo))));
    setDesde(leerFecha(a.data?.valor));
    setCargando(false);
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const movs = useMemo(() => movimientosMontada({
    ingresos: store.ingresos ?? [], gastos: store.gastos ?? [], gastosEvento: store.gastosEvento ?? [], movimientosSocios: store.movimientosSocios ?? [],
    socios: store.socios ?? [], facturas: store.facturas ?? [], equipo: store.equipo ?? [],
  }), [store.ingresos, store.gastos, store.gastosEvento, store.movimientosSocios, store.socios, store.facturas, store.equipo]);
  const hoy = hoyISO();
  const est = useMemo(() => cajaCalculada(cuentas, saldos, movs, hoy, desde), [cuentas, saldos, movs, hoy, desde]);
  /** Lo que se puede repartir con el colchón: null si todavía no hay ningún saldo. */
  const saldoCaja = est.filas.some((f) => f.calculado !== null) ? est.total : null;
  return { cuentas, setCuentas, saldos, setSaldos, desde, setDesde, est, saldoCaja, cargando, error, recargar: cargar };
}
