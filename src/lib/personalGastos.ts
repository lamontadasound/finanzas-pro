// En qué se va el dinero: por categoría, por sitio y lo que se podía evitar. Sale solo de lo apuntado.
import { mesAnterior, saldoDe, type Consejo, type CuentaPersonal, type MovPersonal } from './personal';

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const suma = (xs: MovPersonal[]) => r2(xs.reduce((a, m) => a + m.importe, 0));
const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' } as Intl.NumberFormatOptions);
export const claveSitio = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

export type Periodo = 'mes' | 'trimestre' | 'anio';
export const PERIODOS: { value: Periodo; label: string }[] = [{ value: 'mes', label: 'Mes' }, { value: 'trimestre', label: '3 meses' }, { value: 'anio', label: '12 meses' }];
/** Meses (AAAA-MM) del periodo que acaba en `mes`, de antiguo a reciente. */
export const mesesDe = (p: Periodo, mes: string) => { const n = { mes: 1, trimestre: 3, anio: 12 }[p]; return Array.from({ length: n }, (_, k) => mesAnterior(mes, n - 1 - k)); };

export interface Grupo { nombre: string; importe: number; veces: number; pct: number }
const agrupar = (gs: MovPersonal[], clave: (m: MovPersonal) => string, nombre: (m: MovPersonal) => string): Grupo[] => {
  const t = suma(gs), mapa = new Map<string, { nombre: string; importe: number; veces: number }>();
  for (const g of gs) { const k = clave(g); if (!k) continue; const x = mapa.get(k) ?? { nombre: nombre(g), importe: 0, veces: 0 }; x.importe = r2(x.importe + g.importe); x.veces += 1; mapa.set(k, x); }
  return [...mapa.values()].map((x) => ({ ...x, pct: t ? Math.round((x.importe / t) * 100) : 0 })).sort((a, b) => b.importe - a.importe);
};

/** Gastos de un periodo, de mayor a menor. Los cobros de la tarjeta son traspasos: no se cuentan otra vez. */
export function analizarGastos(movs: MovPersonal[], meses: string[], hoy: string) {
  const dentro = new Set(meses), gs = movs.filter((m) => m.tipo === 'gasto' && dentro.has(m.fecha.slice(0, 7)) && m.fecha <= hoy);
  const conDatos = new Set(gs.map((g) => g.fecha.slice(0, 7))).size, evitables = gs.filter((g) => g.evitable);
  return { gastos: gs, total: suma(gs), meses: conDatos, categorias: agrupar(gs, (g) => g.categoria, (g) => g.categoria), sitios: agrupar(gs, (g) => claveSitio(g.concepto), (g) => g.concepto.trim()), evitables: agrupar(evitables, (g) => claveSitio(g.concepto) || g.categoria, (g) => g.concepto.trim() || g.categoria), evitable: suma(evitables) };
}

const dia = (mes: string, d: number) => { const [y, m] = mes.split('-').map(Number); return `${mes}-${String(Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, '0')}`; };
export interface EstadoTarjeta { debe: number; desde?: string; hasta?: string; /** Ha pasado la fecha y no está apuntado el cobro. */ sinApuntar: boolean; ultimo?: MovPersonal }
/** Lo que se debe en una tarjeta y cuándo suelen pasarla. El cobro lo apunta la persona. */
export function estadoTarjeta(c: CuentaPersonal, movs: MovPersonal[], hoy: string): EstadoTarjeta {
  const debe = saldoDe(c, movs, hoy), ultimo = movs.filter((m) => m.destinoId === c.id && m.tipo === 'traspaso').sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  if (!c.cargoDesde || !c.cargoHasta) return { debe, sinApuntar: false, ultimo };
  const mes = hoy.slice(0, 7), cobrado = !!ultimo && ultimo.fecha.slice(0, 7) >= mes, vencido = hoy > dia(mes, c.cargoHasta);
  // Si este mes no hay nada anterior al cargo, no falta ningún cobro: toca el mes que viene.
  const habia = movs.some((m) => m.cuentaId === c.id && m.tipo === 'gasto' && m.fecha <= dia(mes, c.cargoHasta!) && (!ultimo || m.fecha > ultimo.fecha));
  const sinApuntar = !cobrado && vencido && debe > 0 && habia, toca = cobrado || vencido ? mesAnterior(cobrado ? ultimo!.fecha.slice(0, 7) : mes, -1) : mes;
  return { debe, desde: dia(toca, c.cargoDesde), hasta: dia(toca, c.cargoHasta), sinApuntar, ultimo };
}

/** Gastos que no son de primera necesidad: donde tiene sentido recortar antes. */
const RECORTABLES = ['Restaurantes', 'Ropa', 'Ocio', 'Viajes', 'Suscripciones'];
/** Orientación para gastar menos, con las cuentas a la vista. No habla de inversiones. */
export function consejosGasto(movs: MovPersonal[], cuentas: CuentaPersonal[], meses: string[], hoy: string): Consejo[] {
  const a = analizarGastos(movs, meses, hoy), out: Consejo[] = [];
  for (const c of cuentas.filter((x) => x.tipo === 'tarjeta')) {
    const e = estadoTarjeta(c, movs, hoy), de = cuentas.find((x) => x.id === c.cargoCuentaId);
    if (e.debe <= 0 || !de) continue;
    const hay = saldoDe(de, movs, hoy);
    if (hay < e.debe) out.push({ tono: 'ojo', titulo: `No llega para pagar ${c.nombre}`, texto: `Debes ${eur(e.debe)} y en ${de.nombre} hay ${eur(hay)}.` });
  }
  if (!a.gastos.length) return [...out, { tono: 'info', titulo: 'Apunta tus gastos', texto: 'Con unas semanas apuntadas te diré en qué se va más y dónde puedes recortar.' }];
  const n = a.meses, top = a.categorias[0];
  if (a.categorias.length > 1) out.push({ tono: 'info', titulo: `Donde más gastas: ${top.nombre}`, texto: `${eur(top.importe)}, el ${top.pct} % de lo que has gastado.` });
  if (a.evitable > 0) out.push({ tono: 'ojo', titulo: `${eur(a.evitable)} que podías evitar`, texto: `Lo has marcado tú. Al mismo ritmo son ${eur((a.evitable / n) * 12)} al año.` });
  const recorte = a.categorias.find((c) => RECORTABLES.includes(c.nombre) && c.importe / n >= 50);
  if (recorte) out.push({ tono: 'ojo', titulo: `Prueba a bajar ${recorte.nombre}`, texto: `Son ${eur(recorte.importe / n)} al mes. Con una cuarta parte menos te quedas ${eur((recorte.importe / n) * 0.25 * 12)} al año.` });
  const hormiga = a.sitios.filter((s) => s.veces >= 4 * n && s.importe / s.veces <= 20).sort((x, y) => y.importe - x.importe)[0];
  if (hormiga) out.push({ tono: 'ojo', titulo: `Gasto pequeño que suma: ${hormiga.nombre}`, texto: `${hormiga.veces} veces, ${eur(hormiga.importe)} en total. Al año serían ${eur((hormiga.importe / n) * 12)}.` });
  const subs = a.categorias.find((c) => c.nombre === 'Suscripciones');
  if (subs && subs !== recorte) out.push({ tono: 'info', titulo: 'Suscripciones', texto: `Pagas ${eur(subs.importe / n)} al mes, ${eur((subs.importe / n) * 12)} al año. Quita las que no uses.` });
  return out;
}
