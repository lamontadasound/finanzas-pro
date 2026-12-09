import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapCuenta, type CuentaCaja, type RawCuenta } from '../lib/caja';

let cache: CuentaCaja[] | null = null;
let pendiente: Promise<CuentaCaja[]> | null = null;
const cargar = () => (pendiente ??= Promise.resolve(supabase.from('cuentas_caja').select('*').eq('linea', 'montada_sound').order('orden'))
  .then(({ data, error }) => { if (error) throw error; cache = (data ?? []).map((r) => mapCuenta(r as RawCuenta)); return cache; })
  .catch(() => { pendiente = null; return [] as CuentaCaja[]; }));

/** Cuentas de caja de La Montada (CaixaBank, BBVA, Efectivo…). Vacío si el usuario no las ve. */
export function useCuentasCaja(): CuentaCaja[] {
  const [cuentas, setCuentas] = useState<CuentaCaja[]>(cache ?? []);
  useEffect(() => { let vivo = true; if (!cache) void cargar().then((c) => { if (vivo) setCuentas(c); }); return () => { vivo = false; }; }, []);
  return cuentas;
}
