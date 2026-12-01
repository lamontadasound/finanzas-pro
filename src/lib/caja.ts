// Caja de La Montada: el dinero que hay en cada sitio (lo escribe Julia) y los
// gastos que se van pagando de ahí. Queda = dinero que había − gastos desde ese día.
// Se guarda en el navegador: no usa la base de datos.
export const CUENTAS = [
  { id: 'montada', label: 'La Montada', color: '#d99a00' },
  { id: 'montadaEfectivo', label: 'La Montada · efectivo', color: '#f0c24b' },
  { id: 'casino', label: 'Casino', color: '#7a2e4a' },
  { id: 'instalaciones', label: 'Instalaciones', color: '#2f6f8f' },
] as const;
export type CuentaId = (typeof CUENTAS)[number]['id'];

export interface GastoCaja { id: string; fecha: string; concepto: string; cuenta: CuentaId; importe: number }
export interface Caja { fechaSaldos: string; saldos: Record<CuentaId, number>; gastos: GastoCaja[] }

const r2 = (x: number) => Math.round((Number(x) || 0) * 100) / 100 || 0;
export const cajaVacia = (fecha: string): Caja => ({ fechaSaldos: fecha, saldos: { montada: 0, montadaEfectivo: 0, casino: 0, instalaciones: 0 }, gastos: [] });

/** Un gasto descuenta si es del día del saldo o posterior; los anteriores ya estaban dentro del dinero que pusiste. */
export const cuentaEnSaldo = (c: Pick<Caja, 'fechaSaldos'>, g: Pick<GastoCaja, 'fecha'>) => g.fecha >= c.fechaSaldos;

export function resumenCaja(c: Caja) {
  const gastado = Object.fromEntries(CUENTAS.map((k) => [k.id, 0])) as Record<CuentaId, number>;
  for (const g of c.gastos) if (cuentaEnSaldo(c, g)) gastado[g.cuenta] = r2(gastado[g.cuenta] + g.importe);
  const cuentas = CUENTAS.map((k) => ({ ...k, habia: r2(c.saldos[k.id]), gastado: gastado[k.id], queda: r2(c.saldos[k.id] - gastado[k.id]) }));
  const suma = (f: (x: (typeof cuentas)[number]) => number, ids?: CuentaId[]) => r2(cuentas.filter((x) => !ids || ids.includes(x.id)).reduce((a, x) => a + f(x), 0));
  return {
    cuentas,
    habia: suma((x) => x.habia), gastado: suma((x) => x.gastado), queda: suma((x) => x.queda),
    /** La Montada entera: banco + efectivo. */
    montadaQueda: suma((x) => x.queda, ['montada', 'montadaEfectivo']),
  };
}

export function validarGasto(g: GastoCaja): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.fecha)) return 'Pon la fecha del gasto.';
  if (!g.concepto.trim()) return 'Escribe en qué se ha gastado.';
  if (!CUENTAS.some((k) => k.id === g.cuenta)) return 'Elige de dónde sale el dinero.';
  if (!(Number.isFinite(g.importe) && g.importe > 0)) return 'El importe tiene que ser mayor que 0.';
  return null;
}

/** Lee lo guardado aunque esté a medias o venga de una versión anterior. */
export function leerCaja(texto: string | null, hoy: string): Caja {
  const base = cajaVacia(hoy);
  if (!texto) return base;
  try {
    const d = JSON.parse(texto) as Partial<Caja>;
    const saldos = { ...base.saldos };
    for (const k of CUENTAS) saldos[k.id] = r2(Number(d.saldos?.[k.id]) || 0);
    const gastos = (Array.isArray(d.gastos) ? d.gastos : [])
      .filter((g): g is GastoCaja => !!g && typeof g.id === 'string' && validarGasto({ ...g, importe: Number(g.importe) }) === null)
      .map((g) => ({ ...g, importe: r2(g.importe) }));
    return { fechaSaldos: typeof d.fechaSaldos === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.fechaSaldos) ? d.fechaSaldos : hoy, saldos, gastos };
  } catch { return base; }
}

export const ordenarGastos = (gs: GastoCaja[]) => [...gs].sort((a, b) => b.fecha.localeCompare(a.fecha));
