// Reglas del CRM de La Montada: listas cerradas, seguimiento y métricas.
// Las comparten la app, el conector de Claude y la tarea diaria (server/crm).
import type { Lead } from './soundLeads';
import { diasEntre } from './caja';

export const PERSONAS_CRM = ['Edu', 'Lola', 'Julia', 'Rodrigo', 'Marco'] as const;
export const SERVICIOS_PEDIDOS = ['Casino', 'Instalación', 'Audiovisual'] as const;
export type ServicioPedido = (typeof SERVICIOS_PEDIDOS)[number];
/** Servicios del lead en la lista corta. Los antiguos (DJ, packs, sonorización…) cuentan como Audiovisual; lo guardado no se toca. */
export function serviciosDe(l: Pick<Lead, 'servicio' | 'servicios_ofrecidos'>): ServicioPedido[] {
  const xs = l.servicios_ofrecidos ?? [];
  if (!xs.length) return ['boda', 'corporativo', 'privado', 'alquiler'].includes(l.servicio) ? ['Audiovisual'] : [];
  return SERVICIOS_PEDIDOS.filter((s) => (s === 'Audiovisual' ? xs.some((x) => x !== 'Casino' && x !== 'Instalación') : xs.includes(s)));
}
const TIPO_AUDIOVISUAL: Record<string, string> = { boda: 'Boda', corporativo: 'Evento corporativo', privado: 'Evento privado', alquiler: 'Alquiler' };
/** «Casino», «Instalación», «Audiovisual · Boda»… Vacío si no se sabe. */
export const textosServicio = (l: Pick<Lead, 'servicio' | 'servicios_ofrecidos'>) => serviciosDe(l).map((s) => (s === 'Audiovisual' && TIPO_AUDIOVISUAL[l.servicio] ? `${s} · ${TIPO_AUDIOVISUAL[l.servicio]}` : s));
export const CANALES = ['Bodas.net', 'WhatsApp', 'Instagram', 'Meta (anuncios)', 'Web', 'Email', 'Recomendación', 'ChatGPT / IA', 'Otro'] as const;
export const MOTIVOS = {
  precio: 'Precio', ghosting: 'Ghosting (dejó de contestar)', competencia: 'Competencia', no_busca: 'No es lo que buscaba', fecha: 'Fecha no disponible',
  zona: 'Fuera de zona / desplazamiento', cancelo: 'Canceló o aplazó el evento', otro: 'Otro',
} as const;
export type MotivoPerdida = keyof typeof MOTIVOS;
export const DIAS_AVISO = 7, DIAS_GHOSTING = 30, DIAS_BORRADO = 30, DIAS_PREAVISO = 3, DIAS_CIERRE = 60;
/** Estados sin seguimiento cuyos datos personales se borran a los 30 días: Perdido y Cerrado (sin saber el resultado). */
export const sinSeguimiento = (l: Lead) => l.estado === 'no_convertido' || l.estado === 'cerrado';
/** Desde aquí «Escrito hoy» rellena solo el primer contacto; antes no se sabe cuándo se respondió. */
const DESDE_PRIMER_CONTACTO = '2026-12-15';

const MS = 86_400_000;
export const sumarDias = (f: string, n: number) => new Date(Date.parse(`${f.slice(0, 10)}T00:00:00Z`) + n * MS).toISOString().slice(0, 10);
const mayor = (...xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).map((x) => x.slice(0, 10)).sort().at(-1) ?? '';
export const nombreLead = (l: Lead) => (l.anonimizado_en || !l.nombre ? `Lead #${l.numero ?? '¿?'}` : l.nombre);

// ── Seguimiento ──────────────────────────────────────────────────────────────
/** Último día en que se supo algo del lead: entró o se le escribió. */
export const ultimaActividad = (l: Lead) => mayor(l.fecha, l.primer_contacto, l.ultimo_contacto);
export const diasSinEscribir = (l: Lead, hoy: string) => Math.max(0, diasEntre(ultimaActividad(l), hoy));
export const tocaEscribir = (l: Lead, hoy: string) => l.estado === 'pendiente' && !l.anonimizado_en && diasSinEscribir(l, hoy) >= DIAS_AVISO;
/** Cambios del botón «Escrito hoy». */
export function escritoHoy(l: Lead, hoy: string, hora: string): Partial<Lead> {
  return { ultimo_contacto: hoy, seguimientos: (l.seguimientos ?? 0) + 1, ultimo_aviso_en: null,
    ...(!l.primer_contacto && l.fecha >= DESDE_PRIMER_CONTACTO ? { primer_contacto: hoy, hora_primer_contacto: hora } : {}) };
}
/** Cerrar sin saber el resultado: no pide motivo; la nota es opcional. */
export const cerrar = (hoy: string, nota?: string): Partial<Lead> => ({ estado: 'cerrado', cierre: hoy, motivo_perdida: null, ...(nota?.trim() && { motivo: nota.trim() }), ultimo_aviso_en: null });
/** Pendientes con `dias` o más sin actividad: candidatos al cierre masivo. */
export const paraCerrar = (ls: Lead[], hoy: string, dias = DIAS_CIERRE) =>
  ls.filter((l) => l.estado === 'pendiente' && !l.anonimizado_en && diasSinEscribir(l, hoy) >= dias).sort((a, b) => diasSinEscribir(b, hoy) - diasSinEscribir(a, hoy));
const soloDigitos = (t?: string | null) => (t ?? '').replace(/\D/g, '').replace(/^(00)?34(?=\d{9}$)/, '');
/** Lead perdido o cerrado del mismo contacto (email o teléfono): si vuelve a escribir, se reabre ese en vez de crear otro. */
export function cerradoDelContacto(ls: Lead[], c: { email?: string | null; telefono?: string | null }): Lead | undefined {
  const e = (c.email ?? '').trim().toLowerCase(), t = soloDigitos(c.telefono);
  if (!e && t.length < 6) return undefined;
  return ls.filter((l) => sinSeguimiento(l) && !l.anonimizado_en && ((e && (l.email ?? '').trim().toLowerCase() === e) || (t.length >= 6 && soloDigitos(l.telefono) === t)))
    .sort((a, b) => (b.cierre ?? b.fecha).localeCompare(a.cierre ?? a.fecha))[0];
}
/** Reabrir un lead perdido o cerrado: 30 días de margen antes de que vuelva a cerrarse solo. */
export const reabrir = (hoy: string): Partial<Lead> => ({ estado: 'pendiente', cierre: null, motivo: '', motivo_perdida: null, conservar_hasta: sumarDias(hoy, DIAS_GHOSTING) });
/** Botón «Mantener 30 días más». */
export const mantener = (l: Lead, hoy: string, inicio: string | null): Partial<Lead> => ({ conservar_hasta: sumarDias(mayor(hoy, fechaBorrado(l, inicio)), DIAS_BORRADO), aviso_borrado_en: null, aviso_borrado_para: null });
/** Día en que se borrarían los datos personales de un lead perdido o cerrado. `inicio` = cuándo se encendió el borrado. */
export function fechaBorrado(l: Lead, inicio: string | null): string | null {
  if (!sinSeguimiento(l) || l.anonimizado_en || !inicio) return null;
  return mayor(sumarDias(mayor(l.cierre ?? l.fecha, inicio), DIAS_BORRADO), l.conservar_hasta);
}
export interface PlanCRM { avisar: Lead[]; ghosting: Lead[]; preavisar: { lead: Lead; fecha: string; para: string }[]; borrar: Lead[] }
/** Qué le toca hacer hoy a la tarea diaria. Apagada (sin `inicio`), nada. */
export function planDiario(leads: Lead[], hoy: string, inicio: string | null): PlanCRM {
  const p: PlanCRM = { avisar: [], ghosting: [], preavisar: [], borrar: [] };
  if (!inicio || hoy < inicio) return p;
  for (const l of leads) {
    if (l.anonimizado_en) continue;
    if (l.estado === 'pendiente') {
      if (diasEntre(mayor(ultimaActividad(l), inicio), hoy) >= DIAS_GHOSTING && !(l.conservar_hasta && l.conservar_hasta > hoy)) p.ghosting.push(l);
      else if (tocaEscribir(l, hoy) && (!l.ultimo_aviso_en || diasEntre(l.ultimo_aviso_en, hoy) >= DIAS_AVISO)) p.avisar.push(l);
      continue;
    }
    const f = fechaBorrado(l, inicio);
    if (!f) continue;
    // Nunca se borra sin haber avisado al menos 3 días antes para esa misma fecha.
    const avisado = l.aviso_borrado_para === f && !!l.aviso_borrado_en;
    if (avisado && hoy >= f && diasEntre(l.aviso_borrado_en!, hoy) >= DIAS_PREAVISO) p.borrar.push(l);
    else if (!avisado && diasEntre(hoy, f) <= DIAS_PREAVISO) p.preavisar.push({ lead: l, fecha: hoy > sumarDias(f, -DIAS_PREAVISO) ? sumarDias(hoy, DIAS_PREAVISO) : f, para: f });
  }
  return p;
}

/** Leads perdidos o cerrados cuyos datos se borran en los próximos días. */
export const seBorraPronto = (l: Lead, hoy: string, inicio: string | null) => { const f = fechaBorrado(l, inicio); return !!f && diasEntre(hoy, f) <= DIAS_PREAVISO; };

// ── Validación ───────────────────────────────────────────────────────────────
/** Solo lo imprescindible: lo demás se completa cuando se sepa (antes bloqueaba guardar cualquier cambio). */
export function errorDeLead(l: Lead): string | null {
  if (!l.nombre.trim()) return 'Pon el nombre.';
  if (!l.fecha) return 'Pon la fecha de entrada.';
  if (l.estado === 'no_convertido') return errorDePerdida(l.motivo_perdida, l.motivo);
  return null;
}
export const errorDePerdida = (m: string | null | undefined, texto: string | undefined) =>
  !m || !(m in MOTIVOS) ? 'Indica por qué se ha perdido.' : m === 'otro' && !texto?.trim() ? 'Escribe el motivo.' : null;

// ── Métricas (cuentan también los leads ya anónimos) ─────────────────────────
/** Horas hasta la primera respuesta. Sin las dos horas solo se sabe en días enteros. */
export function respuesta(l: Lead): { horas: number; exacta: boolean } | null {
  if (!l.primer_contacto) return null;
  const exacta = !!l.hora_entrada && !!l.hora_primer_contacto;
  const t = (f: string, h?: string | null) => Date.parse(`${f.slice(0, 10)}T${exacta && h ? h.slice(0, 5) : '00:00'}:00Z`);
  const horas = (t(l.primer_contacto, l.hora_primer_contacto) - t(l.fecha, l.hora_entrada)) / 3_600_000;
  return Number.isFinite(horas) && horas >= 0 ? { horas, exacta } : null;
}
/** Con horas apuntadas se enseña en horas; si solo hay fechas, menos de un día es «el mismo día». */
export const textoRespuesta = (horas: number | null, exacta = false) => horas == null ? 'Sin datos' : horas < 24 && !exacta ? 'el mismo día' : horas < 1 ? `${Math.round(horas * 60)} min` : horas < 24 ? `${Math.round(horas)} h` : `${(Math.round(horas / 2.4) / 10).toLocaleString('es-ES')} días`;
/** Importe del lead: lo acordado si se cerró; si no, el presupuesto enviado. */
export const importeLead = (l: Lead) => l.precio_acordado ?? l.presupuesto_importe ?? null;
const r2 = (n: number) => Math.round(n * 100) / 100;
const media = (xs: number[]) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
export interface GrupoCRM { clave: string; total: number; convertidos: number; perdidos: number; pendientes: number; cerrados: number;
  /** Convertidos sobre todos los leads. */ conversion: number;
  /** Convertidos sobre los de resultado conocido (convertidos + perdidos); null si no hay ninguno. */ conversionConocida: number | null; importe: number; importeMedio: number | null; respuestaHoras: number | null; respuestaExacta: boolean }
export function grupo(clave: string, ls: Lead[]): GrupoCRM {
  const ganados = ls.filter((l) => l.estado === 'convertido'), imp = ganados.map(importeLead).filter((n): n is number => n != null).map(Number);
  const rs = ls.map(respuesta).filter((x) => x != null);
  const perdidos = ls.filter((l) => l.estado === 'no_convertido').length, conocidos = ganados.length + perdidos;
  return { clave, total: ls.length, convertidos: ganados.length, perdidos, pendientes: ls.filter((l) => l.estado === 'pendiente').length, cerrados: ls.filter((l) => l.estado === 'cerrado').length,
    conversion: ls.length ? Math.round((1000 * ganados.length) / ls.length) / 10 : 0, conversionConocida: conocidos ? Math.round((1000 * ganados.length) / conocidos) / 10 : null, importe: r2(imp.reduce((a, b) => a + b, 0)), importeMedio: media(imp),
    respuestaHoras: media(rs.map((x) => x.horas)), respuestaExacta: rs.length > 0 && rs.every((x) => x.exacta) };
}
function agrupar(ls: Lead[], claves: (l: Lead) => string[]): GrupoCRM[] {
  const m = new Map<string, Lead[]>();
  for (const l of ls) for (const k of new Set(claves(l))) m.set(k, [...(m.get(k) ?? []), l]);
  return [...m].map(([k, xs]) => grupo(k, xs)).sort((a, b) => b.total - a.total || a.clave.localeCompare(b.clave, 'es'));
}
const TRAMOS = ['El mismo día', 'Al día siguiente', 'De 2 a 3 días', 'Más de 3 días', 'Sin apuntar'];
export const tramoRespuesta = (l: Lead) => { const r = respuesta(l); if (!r) return TRAMOS[4]; const d = diasEntre(l.fecha, l.primer_contacto!); return d < 1 ? TRAMOS[0] : d < 2 ? TRAMOS[1] : d <= 3 ? TRAMOS[2] : TRAMOS[3]; };
export function metricasCRM(ls: Lead[]) {
  const ganados = ls.filter((l) => l.estado === 'convertido'), perdidos = ls.filter((l) => l.estado === 'no_convertido');
  const importes = (xs: Lead[]) => xs.map(importeLead).filter((n): n is number => n != null).map(Number);
  const meses = [...new Set(ls.map((l) => l.fecha.slice(0, 7)))].sort();
  const canales = agrupar(ls, (l) => [l.canal || 'Sin indicar']);
  return {
    total: grupo('Total', ls), canales,
    servicios: agrupar(ls, (l) => { const xs = textosServicio(l); return xs.length ? xs : ['Sin indicar']; }),
    personas: agrupar(ls, (l) => [l.contacto.trim() || 'Sin asignar']).sort((a, b) => Number(a.clave === 'Sin asignar') - Number(b.clave === 'Sin asignar') || b.convertidos - a.convertidos || b.conversion - a.conversion || b.total - a.total),
    recomendadores: agrupar(ls.filter((l) => l.canal === 'Recomendación'), (l) => [l.recomendado_por?.trim() || 'Sin indicar']),
    canalPorMes: meses.map((mes) => ({ mes, total: ls.filter((l) => l.fecha.startsWith(mes)).length, canales: Object.fromEntries(canales.map((c) => [c.clave, ls.filter((l) => l.fecha.startsWith(mes) && (l.canal || 'Sin indicar') === c.clave).length])) })),
    motivos: [...perdidos.reduce((m, l) => { const k = l.motivo_perdida ? MOTIVOS[l.motivo_perdida] : 'Sin clasificar'; return m.set(k, (m.get(k) ?? 0) + 1); }, new Map<string, number>())].map(([motivo, n]) => ({ motivo, n })).sort((a, b) => b.n - a.n),
    presupuestoMedio: { ganado: media(importes(ganados)), perdido: media(importes(perdidos)), nGanado: importes(ganados).length, nPerdido: importes(perdidos).length },
    porRespuesta: TRAMOS.map((t) => grupo(t, ls.filter((l) => tramoRespuesta(l) === t))).filter((g) => g.total),
  };
}
