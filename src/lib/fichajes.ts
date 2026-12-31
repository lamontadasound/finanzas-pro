// Fichajes de la app de stock: trimestres, a quién pertenece cada jornada y el PDF que se manda al trabajador.
import { jsPDF } from 'jspdf';

export interface Jornada {
  id: string; staff_id: string; staff_name: string; event_name: string | null; started_at: string; ended_at: string | null;
  breaks: { start: string; end: string | null }[] | null; voided_at: string | null;
  changes: { action: string; reason: string; by: string; before: { started_at: string; ended_at: string | null } | null }[];
}
export interface FichajeTrimestre { id: string; trabajador_id: string; trimestre: string; documento_id: string | null; jornadas: number; minutos: number; abiertas: number; preparado_en: string; enviado_en: string | null; enviado_a: string | null }

const reloj = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** ISO → «2026-10-02 18:30» en Madrid. */
const madrid = (iso: string | number) => reloj.format(new Date(iso)).slice(0, 16);
export const diaDe = (iso: string) => madrid(iso).slice(0, 10);
const hora = (iso: string) => madrid(iso).slice(11, 16);
/** Medianoche de Madrid de ese día, en ISO. */
export function medianoche(dia: string): string {
  const t = Date.parse(`${dia}T00:00:00Z`), desfase = Date.parse(`${reloj.format(new Date(t)).replace(' ', 'T')}Z`) - t;
  return new Date(t - desfase).toISOString();
}

// ── Trimestres: «2026-T4» ──
export const trimestreDe = (dia: string) => `${dia.slice(0, 4)}-T${Math.ceil(Number(dia.slice(5, 7)) / 3)}`;
export function anterior(t: string): string { const a = Number(t.slice(0, 4)), n = Number(t[6]); return n === 1 ? `${a - 1}-T4` : `${a}-T${n - 1}`; }
export const esTrimestre = (t: unknown): t is string => typeof t === 'string' && /^20\d{2}-T[1-4]$/.test(t);
/** El último trimestre terminado. */
export const ultimoTerminado = (hoy: string) => anterior(trimestreDe(hoy));
export const mesesDe = (t: string) => [2, 1, 0].map((r) => `${t.slice(0, 4)}-${String(Number(t[6]) * 3 - r).padStart(2, '0')}`);
export function limites(t: string) {
  const [ini] = mesesDe(t), n = Number(t[6]), fin = n === 4 ? `${Number(t.slice(0, 4)) + 1}-01-01` : `${t.slice(0, 4)}-${String(n * 3 + 1).padStart(2, '0')}-01`;
  return { desde: medianoche(`${ini}-01`), hasta: medianoche(fin) };
}
export const nombreTrimestre = (t: string) => `${t[6]}.º trimestre de ${t.slice(0, 4)}`;
const mes = (m: string) => { const x = new Date(`${m}-01T12:00:00Z`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' }); return x[0].toUpperCase() + x.slice(1); };

// ── Cuentas: igual que en stock, con los minutos que se ven ──
const minuto = (iso: string) => Math.floor(Date.parse(iso) / 60_000);
const pausas = (j: Jornada) => (j.breaks ?? []).reduce((s, b) => s + (b.end ? minuto(b.end) - minuto(b.start) : 0), 0);
export const trabajados = (j: Jornada) => (j.ended_at && !j.voided_at ? Math.max(0, minuto(j.ended_at) - minuto(j.started_at) - pausas(j)) : 0);
export const resumen = (js: Jornada[]) => ({ jornadas: js.filter((j) => j.ended_at && !j.voided_at).length, minutos: js.reduce((s, j) => s + trabajados(j), 0), abiertas: js.filter((j) => !j.ended_at && !j.voided_at).length });
export const horas = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;

const palabras = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** La misma persona en las dos apps: todas las palabras del nombre más corto están en el otro (al menos nombre y apellido). */
export function mismaPersona(a: string, b: string): boolean {
  const [x, y] = [palabras(a), palabras(b)].sort((p, q) => p.length - q.length);
  return x.length >= 2 ? x.every((p) => y.includes(p)) : x.length === 1 && y.length === 1 && x[0] === y[0];
}
/** Reparte las jornadas entre los trabajadores. Si un nombre encaja con dos, no se adivina: va a «sinFicha». */
export function repartir<T extends { id: string; nombre: string }>(js: Jornada[], ts: T[]) {
  const porPersona = new Map<string, Jornada[]>(), conFicha = new Map<string, { t: T; jornadas: Jornada[] }>(), sinFicha: string[] = [];
  for (const j of js) porPersona.set(j.staff_id, [...(porPersona.get(j.staff_id) ?? []), j]);
  for (const suyas of porPersona.values()) {
    const quien = ts.filter((t) => mismaPersona(t.nombre, suyas[0].staff_name));
    if (quien.length !== 1) { sinFicha.push(suyas[0].staff_name); continue; }
    const t = quien[0], ya = conFicha.get(t.id)?.jornadas ?? [];
    conFicha.set(t.id, { t, jornadas: [...ya, ...suyas].sort((a, b) => a.started_at.localeCompare(b.started_at)) });
  }
  return { conFicha: [...conFicha.values()], sinFicha };
}

export const correoFichaje = (nombre: string, f: Pick<FichajeTrimestre, 'trimestre' | 'jornadas' | 'minutos'>) => ({
  asunto: `Registro de jornada · ${nombreTrimestre(f.trimestre)}`,
  texto: `Hola, ${nombre.trim().split(/\s+/)[0]}:\n\nTe enviamos el registro de tus jornadas del ${nombreTrimestre(f.trimestre)}: ${f.jornadas} ${f.jornadas === 1 ? 'jornada' : 'jornadas'}, ${horas(f.minutos)}.\n\nRevísalo y, si está todo bien, devuélvenoslo firmado. Si ves algún error, contesta a este correo.\n\nUn saludo,\nLa Montada Sound`,
});

const MANUAL: Record<string, string> = { salida_olvidada: 'Salida olvidada', alta_manual: 'Añadida a mano', correccion: 'Corregida', anulacion: 'Anulada' };
const notas = (j: Jornada) => [j.event_name, ...j.changes.filter((c) => MANUAL[c.action]).map((c) => `${MANUAL[c.action]} por ${c.by}: ${c.reason}.${c.action === 'correccion' && c.before ? ` Antes: ${hora(c.before.started_at)}–${c.before.ended_at ? hora(c.before.ended_at) : 'abierta'}.` : ''}`.replace('..', '.'))].filter(Boolean).join(' · ');

/** Un PDF con los tres meses, el total y el hueco para firmar. */
export function pdfFichajes(p: { nombre: string; dni: string; empresa: string; cif: string }, trimestre: string, js: Jornada[], ahora = Date.now()) {
  const d = new jsPDF({ unit: 'mm', format: 'a4' }), X = [14, 38, 55, 76, 94, 119], ANCHO = 196 - X[5] - 2;
  let y = 0;
  const cab = () => {
    d.setTextColor(20).setFont('helvetica', 'bold').setFontSize(15).text('Registro de jornada', 14, 18);
    d.setFont('helvetica', 'normal').setFontSize(10).text(nombreTrimestre(trimestre), 196, 18, { align: 'right' });
    d.text(`Empresa: ${p.empresa}   ·   CIF: ${p.cif}`, 14, 27).text(`Trabajador/a: ${p.nombre}`, 14, 33).text(`DNI/NIE: ${p.dni || '______________________'}`, 196, 33, { align: 'right' });
    y = 43;
  };
  const sitio = (alto: number) => { if (y + alto > 278) { d.addPage(); cab(); } };
  const columnas = () => { d.setFillColor(29, 29, 31).rect(14, y - 4.5, 182, 6.5, 'F'); d.setTextColor(255).setFont('helvetica', 'bold').setFontSize(8.5); ['Fecha', 'Entrada', 'Salida', 'Pausas', 'Trabajado', 'Evento y observaciones'].forEach((t, i) => d.text(t, X[i] + 1.5, y)); d.setTextColor(30).setFont('helvetica', 'normal'); y += 6.5; };
  cab();
  for (const m of mesesDe(trimestre)) {
    const suyas = js.filter((j) => diaDe(j.started_at).startsWith(m)), r = resumen(suyas);
    sitio(26); d.setTextColor(20).setFont('helvetica', 'bold').setFontSize(11).text(mes(m), 14, y); d.setFont('helvetica', 'normal').setFontSize(9.5).text(suyas.length ? horas(r.minutos) : 'Sin jornadas', 196, y, { align: 'right' }); y += 7.5;
    if (suyas.length) columnas(); else { y += 2; continue; }
    for (const j of suyas) {
      d.setFontSize(8.5);
      const obs = d.splitTextToSize(notas(j), ANCHO) as string[], alto = Math.max(1, obs.length) * 3.8 + 2.4, pagina = d.getNumberOfPages();
      sitio(alto); if (d.getNumberOfPages() !== pagina) columnas();
      const otroDia = j.ended_at && diaDe(j.ended_at) !== diaDe(j.started_at);
      [diaDe(j.started_at).split('-').reverse().join('/'), hora(j.started_at), j.ended_at ? hora(j.ended_at) + (otroDia ? ' (+1)' : '') : 'En curso', pausas(j) ? `${pausas(j)} min` : '-', j.voided_at ? 'Anulada' : j.ended_at ? horas(trabajados(j)) : '-'].forEach((t, i) => d.text(t, X[i] + 1.5, y));
      if (obs.length) d.text(obs, X[5] + 1.5, y);
      y += alto; d.setDrawColor(220).setLineWidth(0.1).line(14, y - 4.6, 196, y - 4.6);
    }
    y += 5;
  }
  const t = resumen(js);
  sitio(62); d.setFillColor(245, 245, 247).rect(14, y - 5.5, 182, 9, 'F').setTextColor(20).setFont('helvetica', 'bold').setFontSize(10.5).text('Total del trimestre', 16, y + 0.4).text(`${t.jornadas} ${t.jornadas === 1 ? 'jornada' : 'jornadas'} · ${horas(t.minutos)}`, 194, y + 0.4, { align: 'right' });
  y += 15; d.setFont('helvetica', 'normal').setFontSize(9).text('Firma del trabajador/a', 14, y).text('Firma y sello de la empresa', 110, y);
  d.setDrawColor(150).line(14, y + 25, 90, y + 25).line(110, y + 25, 196, y + 25);
  d.setFontSize(7.5).setTextColor(110).text('(+1): la salida es del día siguiente. La jornada cuenta en el día en que empieza.', 14, y + 32);
  const n = d.getNumberOfPages();
  for (let i = 1; i <= n; i++) { d.setPage(i); d.setFontSize(7.5).setTextColor(110).text(`Registro diario de jornada. Generado el ${madrid(ahora)}`, 14, 290).text(`${i}/${n}`, 196, 290, { align: 'right' }); }
  return d;
}
