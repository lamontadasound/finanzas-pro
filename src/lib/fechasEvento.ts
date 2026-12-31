// Eventos de uno o varios días. `fechaFin` vacía = un solo día.
type ConFechas = { fechaEvento: string; fechaFin?: string | null };
export const ultimoDia = (e: ConFechas) => { const a = (e.fechaEvento ?? '').slice(0, 10); return e.fechaFin && e.fechaFin > a ? e.fechaFin : a; };
export function diasEvento(e: ConFechas): string[] {
  const fin = ultimoDia(e), out: string[] = [], d = new Date(`${(e.fechaEvento ?? '').slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return out;
  for (; out.length < 366; d.setUTCDate(d.getUTCDate() + 1)) { const iso = d.toISOString().slice(0, 10); if (iso > fin) break; out.push(iso); }
  return out;
}
/** «15 – 17 ene 2027 · 3 días»; vacío si es de un solo día. */
export function textoVariosDias(e: ConFechas): string {
  const a = (e.fechaEvento ?? '').slice(0, 10), b = ultimoDia(e);
  if (!a || a === b) return '';
  const t = (f: string, o: Intl.DateTimeFormatOptions) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', o);
  const ini = a.slice(0, 7) === b.slice(0, 7) ? t(a, { day: 'numeric' }) : t(a, { day: 'numeric', month: 'short', ...(a.slice(0, 4) !== b.slice(0, 4) && { year: 'numeric' }) });
  return `${ini} – ${t(b, { day: 'numeric', month: 'short', year: 'numeric' })} · ${diasEvento(e).length} días`;
}
