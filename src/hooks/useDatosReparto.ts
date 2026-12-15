import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { estadoCaja, mapCuenta, mapSaldo, type RawCuenta, type RawSaldo } from '../lib/caja';
import { CLAVE_DEUDA, leerDeuda, mapAsignacion, mapPorcentaje, toDbAsignacion, type AsignacionReparto, type PorcentajeSublinea, type RawAsignacion, type RawPorcentaje } from '../lib/repartoTrimestre';

const hoy = () => new Date().toISOString().slice(0, 10);

/** Datos que comparten las vistas anual y trimestral de Reparto. */
export function useDatosReparto() {
  const [porcentajes, setPorcentajes] = useState<PorcentajeSublinea[]>([]);
  const [colchon, setColchon] = useState(5000);
  const [deuda, setDeuda] = useState<number | null>(null);
  const [saldoCaja, setSaldoCaja] = useState<number | null>(null);
  const [asignaciones, setAsignaciones] = useState<AsignacionReparto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const recargarAsignaciones = useCallback(async () => {
    const { data, error: e } = await supabase.from('reparto_asignaciones').select('movimiento_id,anio,trimestre,sublinea,importe');
    if (e) setError(e.message); else setAsignaciones((data ?? []).map((r) => mapAsignacion(r as RawAsignacion)));
  }, []);

  useEffect(() => {
    let activo = true;
    void Promise.all([
      supabase.from('reparto_sublineas').select('sublinea,socio_id,porcentaje,desde'),
      supabase.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', 'colchon_caja').maybeSingle(),
      supabase.from('cuentas_caja').select('*').eq('linea', 'montada_sound'),
      supabase.from('saldos_caja').select('*'),
      supabase.from('reparto_asignaciones').select('movimiento_id,anio,trimestre,sublinea,importe'),
      supabase.from('ajustes_linea').select('valor').eq('linea', 'montada_sound').eq('clave', CLAVE_DEUDA).maybeSingle(),
    ]).then(([p, a, c, s, r, de]) => {
      if (!activo) return;
      const err = p.error ?? a.error ?? c.error ?? s.error ?? r.error ?? de.error;
      if (err) setError(err.message);
      setPorcentajes((p.data ?? []).map((x) => mapPorcentaje(x as RawPorcentaje)));
      if (a.data && Number.isFinite(Number(a.data.valor))) setColchon(Number(a.data.valor));
      setDeuda(leerDeuda(de.data?.valor));
      const saldos = (s.data ?? []).map((x) => mapSaldo(x as RawSaldo));
      setSaldoCaja(saldos.length ? estadoCaja((c.data ?? []).map((x) => mapCuenta(x as RawCuenta)), saldos, hoy()).total : null);
      setAsignaciones((r.data ?? []).map((x) => mapAsignacion(x as RawAsignacion)));
      setCargando(false);
    });
    return () => { activo = false; };
  }, []);

  /** Sustituye las asignaciones de un reparto (trimestres y sublíneas). */
  const guardarAsignaciones = useCallback(async (movimientoId: string, filas: AsignacionReparto[]) => {
    const { error: e1 } = await supabase.from('reparto_asignaciones').delete().eq('movimiento_id', movimientoId);
    if (e1) throw new Error(`No se pudieron guardar los trimestres del reparto: ${e1.message}`);
    if (filas.length) {
      const { error: e2 } = await supabase.from('reparto_asignaciones').insert(filas.map((f) => toDbAsignacion({ ...f, movimientoId })));
      if (e2) throw new Error(`No se pudieron guardar los trimestres del reparto: ${e2.message}`);
    }
    setAsignaciones((old) => [...old.filter((a) => a.movimientoId !== movimientoId), ...filas.map((f) => ({ ...f, movimientoId }))]);
  }, []);

  /** Deuda que queda al cerrar 2026: hasta pagarla no hay reparto. */
  const guardarDeuda = useCallback(async (valor: number) => {
    const { error: e } = await supabase.from('ajustes_linea').upsert({ linea: 'montada_sound', clave: CLAVE_DEUDA, valor, updated_at: new Date().toISOString() });
    if (e) throw new Error(`No se pudo guardar la deuda: ${e.message}`);
    setDeuda(valor);
  }, []);

  return { porcentajes, setPorcentajes, colchon, setColchon, deuda, guardarDeuda, saldoCaja, asignaciones, cargando, error, recargarAsignaciones, guardarAsignaciones };
}
