import { describe, expect, it } from 'vitest';
import { anterior, correoFichaje, limites, mesesDe, mismaPersona, pdfFichajes, repartir, resumen, ultimoTerminado, type Jornada } from './fichajes';
import { diasEvento, textoVariosDias, ultimoDia } from './fechasEvento';
import { fechaLibre } from './crmRespuestas';
import { mapIngreso, toDbIngreso } from './dbMap';
import type { Ingreso } from '../types';
import { preparar, enviar, prepararAutomatico } from '../../server/crm/fichajes';

const j = (o: Partial<Jornada> = {}): Jornada => ({ id: '11111111-1111-1111-1111-111111111112', staff_id: 's1', staff_name: 'Jorge Calderero', event_name: 'Boda', started_at: '2026-10-02T16:00:00Z', ended_at: '2026-10-03T00:30:00Z', breaks: [{ start: '2026-10-02T20:00:00Z', end: '2026-10-02T20:30:00Z' }], voided_at: null, changes: [], ...o });
describe('fichajes', () => {
  it('trimestres en hora de Madrid', () => {
    expect(ultimoTerminado('2026-12-31')).toBe('2026-T3'); expect(ultimoTerminado('2027-01-01')).toBe('2026-T4'); expect(anterior('2027-T1')).toBe('2026-T4');
    expect(mesesDe('2026-T4')).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(limites('2026-T4')).toEqual({ desde: '2026-09-30T22:00:00.000Z', hasta: '2026-12-31T23:00:00.000Z' });
  });
  it('suma sin pausas, anuladas ni abiertas', () => expect(resumen([j(), j({ voided_at: 'x' }), j({ ended_at: null })])).toEqual({ jornadas: 1, minutos: 480, abiertas: 1 }));
  it('casa a la persona por nombre y no adivina', () => {
    expect(mismaPersona('Jorge Calderero', 'Jorge Calderero López')).toBe(true); expect(mismaPersona('Jorge', 'Jorge Calderero')).toBe(false); expect(mismaPersona('Álvaro Giquel', 'alvaro giquel')).toBe(true);
    const r = repartir([j(), j({ staff_id: 's2', staff_name: 'Marco Regidor' })], [{ id: 'a', nombre: 'Jorge Calderero López' }]);
    expect(r.conFicha.map((x) => x.t.id)).toEqual(['a']); expect(r.sinFicha).toEqual(['Marco Regidor']);
    expect(repartir([j()], [{ id: 'a', nombre: 'Jorge Calderero López' }, { id: 'b', nombre: 'Jorge Calderero Ruiz' }]).conFicha).toEqual([]);
  });
  it('hace el PDF aunque haya muchas jornadas', () => {
    const muchas = Array.from({ length: 70 }, (_, i) => j({ id: String(i), changes: [{ action: 'correccion', reason: 'Se le olvidó salir y lo apuntó al día siguiente', by: 'Julia', before: { started_at: '2026-10-02T15:00:00Z', ended_at: null } }] }));
    expect(pdfFichajes({ nombre: 'Jorge', dni: '', empresa: 'X', cif: 'B' }, '2026-T4', muchas).getNumberOfPages()).toBeGreaterThan(2);
    expect(correoFichaje('Jorge Calderero', { trimestre: '2026-T4', jornadas: 1, minutos: 480 }).texto).toContain('4.º trimestre de 2026: 1 jornada, 8 h 00 min');
  });
});
describe('eventos de varios días', () => {
  const e = { fechaEvento: '2027-01-30', fechaFin: '2027-02-01' };
  it('días, último día y ocupación', () => {
    expect(diasEvento(e)).toEqual(['2027-01-30', '2027-01-31', '2027-02-01']); expect(ultimoDia({ fechaEvento: '2027-01-30' })).toBe('2027-01-30'); expect(textoVariosDias({ fechaEvento: '2027-01-30' })).toBe('');
    const ev = [{ fecha: '2027-01-30', fin: '2027-02-01' }]; expect(fechaLibre('2027-01-31', ev, '2026-12-31')).toBe(false); expect(fechaLibre('2027-02-02', ev, '2026-12-31')).toBe(true);
  });
  it('no guarda un último día anterior al primero', () => {
    const i = { id: 'a', fechaEvento: '2027-01-30', fechaFin: '2027-02-01', ubicacion: ' IFEMA ' } as Ingreso, f = toDbIngreso(i);
    expect([f.fecha_fin, f.ubicacion, mapIngreso(f).fechaFin]).toEqual(['2027-02-01', 'IFEMA', '2027-02-01']); expect(toDbIngreso({ ...i, fechaEvento: '2027-03-01' }).fecha_fin).toBeNull();
  });
});

/** Base de datos mínima en memoria con lo que usan los fichajes. */
function base(email = 'jorge@example.com') {
  const T: Record<string, Record<string, unknown>[]> = { trabajadores: [{ id: '11111111-1111-1111-1111-111111111111', nombre: 'Jorge Calderero López', dni: '', email }], fichajes_trimestre: [], empresa_documentos: [], mcp_auditoria: [], crm_personas: [], profiles: [] }, ficheros = new Map<string, Buffer>();
  const from = (t: string) => {
    let filas = () => T[t]; const filtros: ((r: Record<string, unknown>) => boolean)[] = []; let accion = (): Record<string, unknown>[] => filas().filter((r) => filtros.every((f) => f(r)));
    const leer = accion; let uno = false;
    const q = {
      select: () => q, eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return q; }, is: (k: string, v: unknown) => { filtros.push((r) => (r[k] ?? null) === v); return q; },
      insert: (r: Record<string, unknown>) => { accion = () => { T[t].push({ ...r }); return [r]; }; return q; },
      upsert: (r: Record<string, unknown>) => { accion = () => { const y = T[t].find((x) => x.trabajador_id === r.trabajador_id && x.trimestre === r.trimestre); if (y) Object.assign(y, r); else T[t].push({ id: crypto.randomUUID(), enviado_en: null, ...r }); return [r]; }; return q; },
      update: (r: Record<string, unknown>) => { accion = () => leer().map((x) => Object.assign(x, r)); return q; }, delete: () => { accion = () => { const d = leer(); T[t] = T[t].filter((x) => !d.includes(x)); return d; }; return q; },
      single: () => { uno = true; return q; }, maybeSingle: () => { uno = true; return q; },
      then: (bien: (x: { data: unknown; error: null }) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve().then(() => { filas = () => T[t]; const d = accion().map((r) => ({ ...r })); return { data: uno ? d[0] ?? null : d, error: null }; }).then(bien, mal),
    }; return q;
  };
  const storage = { from: () => ({ upload: async (p: string, b: Buffer) => { ficheros.set(p, b); return { error: null }; }, remove: async (ps: string[]) => { ps.forEach((p) => ficheros.delete(p)); return {}; }, download: async (p: string) => ({ data: new Blob([new Uint8Array(ficheros.get(p)!)]), error: null }) }) };
  return { T, ficheros, db: { from, storage } as never };
}
describe('preparar y enviar', () => {
  const traer = async () => [j()];
  it('prepara, sustituye el borrador y solo envía una vez', async () => {
    const b = base(), mandados: string[] = [], mandar = async (a: string, m: { adjuntos?: unknown[] }) => { mandados.push(`${a} ${m.adjuntos?.length}`); return true; };
    await expect(preparar(b.db, '2026-T4', '2026-12-31', false, traer)).rejects.toThrow('terminado');
    expect((await preparar(b.db, '2026-T4', '2027-01-02', false, traer)).preparados).toEqual(['Jorge Calderero López']);
    await preparar(b.db, '2026-T4', '2027-01-02', false, traer); expect([b.T.empresa_documentos.length, b.ficheros.size, b.T.fichajes_trimestre.length]).toEqual([1, 1, 1]);
    expect((await prepararAutomatico(b.db, '2027-01-03', traer))?.preparados).toEqual([]); expect(await prepararAutomatico(b.db, '2027-02-01', traer)).toBeNull();
    const id = b.T.fichajes_trimestre[0].id as string; expect(mandados).toEqual([]);
    expect((await enviar(b.db, id, 'u', false, mandar)).ok).toBe(true); expect((await enviar(b.db, id, 'u', false, mandar)).ok).toBe(false); expect(mandados).toEqual(['jorge@example.com 1']);
    expect((await preparar(b.db, '2026-T4', '2027-01-02', false, traer)).preparados).toEqual([]);
  });
  it('si falla el correo, queda sin enviar; sin correo, lo dice', async () => {
    const b = base(); await preparar(b.db, '2026-T4', '2027-01-02', false, traer); const id = b.T.fichajes_trimestre[0].id as string;
    expect((await enviar(b.db, id, 'u', false, async () => false)).ok).toBe(false); expect(b.T.fichajes_trimestre[0].enviado_en).toBeNull();
    const c = base(''); await preparar(c.db, '2026-T4', '2027-01-02', false, traer); expect((await enviar(c.db, c.T.fichajes_trimestre[0].id as string, 'u', false, async () => true)).texto).toContain('Falta el correo');
  });
});
