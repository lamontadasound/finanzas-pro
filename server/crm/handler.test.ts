// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ejecutar } from './handler';
import { correo, titulo } from './mensajes';
import type { Lead } from '../../src/lib/soundLeads';

type F = Record<string, unknown>;
/** Base de datos de mentira con lo justo que usa la tarea. */
function falsa(leads: F[], inicio: string | null) {
  const t: Record<string, F[]> = { sound_leads: leads, crm_config: [{ id: 1, activo_desde: inicio }], crm_personas: [{ nombre: 'Julia', usuario_id: 'j' }, { nombre: 'Edu', usuario_id: 'e' }, { nombre: 'Rodrigo', usuario_id: null }], profiles: [{ id: 'j', email: 'j@x.es', activo: true }, { id: 'e', email: 'e@x.es', activo: true }], crm_push: [], crm_ejecuciones: [], mcp_auditoria: [], crm_claves: [] };
  const from = (n: string) => {
    let op: 'select' | 'update' | 'delete' = 'select', cambio: F = {}; const fs: ((r: F) => boolean)[] = [];
    const run = () => { const xs = t[n].filter((r) => fs.every((f) => f(r))); if (op === 'update') xs.forEach((r) => Object.assign(r, cambio)); if (op === 'delete') t[n] = t[n].filter((r) => !xs.includes(r)); return { data: xs.map((r) => ({ ...r })), error: null }; };
    const q: Record<string, unknown> = { select: () => q, limit: () => q, eq: (k: string, v: unknown) => { fs.push((r) => r[k] === v); return q; }, is: (k: string, v: unknown) => { fs.push((r) => (r[k] ?? null) === v); return q; }, update: (c: F) => { op = 'update'; cambio = c; return q; }, delete: () => { op = 'delete'; return q; },
      insert: async (f: F) => { if (n === 'crm_ejecuciones' && t[n].some((r) => r.dia === f.dia)) return { data: null, error: { code: '23505', message: 'dup' } }; t[n].push(f); return { data: null, error: null }; },
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }), then: (a: (x: unknown) => unknown, b: (e: unknown) => unknown) => Promise.resolve(run()).then(a, b) };
    return q;
  };
  const rpc = async (_: string, { p_id }: { p_id: string }) => { const l = t.sound_leads.find((x) => x.id === p_id)!; if (l.estado !== 'no_convertido') return { data: null, error: null }; Object.assign(l, { nombre: `Lead #${l.numero}`, anonimizado_en: 'hoy' }); return { data: l.numero, error: null }; };
  return { t, db: { from, rpc } as unknown as SupabaseClient };
}
const lead = (n: number, x: F) => ({ id: `l${n}`, numero: n, nombre: `Persona ${n}`, contacto: 'Edu', canal: 'Web', estado: 'pendiente', fecha: '2026-12-01', eliminado: false, ...x });

describe('tarea diaria del CRM', () => {
  it('apagada no toca nada', async () => {
    const { t, db } = falsa([lead(1, { fecha: '2026-01-01' })], null);
    expect(await ejecutar(db, '2026-12-16')).toEqual({ activo: false });
    expect([t.mcp_auditoria.length, t.sound_leads[0].estado]).toEqual([0, 'pendiente']);
  });
  it('avisa, pasa a ghosting, preavisa y borra; y solo una vez al día', async () => {
    const perdido = { estado: 'no_convertido', cierre: '2026-11-01' };
    const { t, db } = falsa([
      lead(1, { contacto: 'Rodrigo' }), lead(2, { fecha: '2026-10-01' }), lead(3, perdido),
      lead(4, { ...perdido, aviso_borrado_en: '2026-11-28', aviso_borrado_para: '2026-12-01' }), lead(5, { estado: 'convertido', cierre: '2026-01-01', fecha: '2026-01-01' }), lead(6, { fecha: '2026-12-14' }),
    ], '2026-01-01');
    const r = await ejecutar(db, '2026-12-16') as unknown as { envios: F[] } & F;
    expect(r).toMatchObject({ avisados: 1, ghosting: 1, preavisos: 1, borrados: 1 });
    // Rodrigo no tiene usuario: su aviso le llega a Julia.
    expect(r.envios.find((e) => e.persona === 'Rodrigo')).toMatchObject({ a: 'Julia' });
    expect(t.sound_leads.map((l) => [l.numero, l.estado, !!l.anonimizado_en])).toEqual([[1, 'pendiente', false], [2, 'no_convertido', false], [3, 'no_convertido', false], [4, 'no_convertido', true], [5, 'convertido', false], [6, 'pendiente', false]]);
    expect(t.mcp_auditoria.map((x) => x.herramienta).sort()).toEqual(['crm_aviso', 'crm_borrar_datos', 'crm_ghosting', 'crm_preaviso_borrado']);
    expect(JSON.stringify(t.mcp_auditoria)).not.toContain('Persona');
    expect(await ejecutar(db, '2026-12-16')).toEqual({ activo: true, ya_hecho: true });
    expect(await ejecutar(db, '2026-12-17')).toMatchObject({ avisados: 0, ghosting: 0, preavisos: 0, borrados: 0 });
  });
  it('los lunes resume todo lo que tiene cada persona, y el correo no lleva nombres', async () => {
    const ls = [lead(1, { ultimo_aviso_en: '2026-12-18' }), lead(2, {})];
    const { db } = falsa(ls, '2026-12-15');
    expect(await ejecutar(db, '2026-12-21')).toMatchObject({ avisados: 2 });
    const p = { persona: 'Edu', lunes: true, volver: ls as unknown as Lead[], preavisar: [], ghosting: [] };
    expect(titulo(p)).toBe('Esta semana: 2 leads a los que volver a escribir');
    expect(JSON.stringify(correo(p, 'https://x', '2026-12-21'))).not.toContain('Persona');
  });
});
