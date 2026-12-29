import migracion from '../../supabase/migrations/20261229180000_codigo_acceso.sql?raw';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { beforeAll, describe, expect, it } from 'vitest';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const S1 = '10000000-0000-4000-8000-000000000001';
const S2 = '10000000-0000-4000-8000-000000000002';
const S3 = '10000000-0000-4000-8000-000000000003';
let db: PGlite;

/** Simula una petición a la API: puerta + consulta, con la sesión indicada. */
const api = async (user: string | null, sesion: string | null, path: string, sql: string) => db.transaction(async (tx) => {
  const role = user ? 'authenticated' : 'anon';
  await tx.query(`select set_config('request.jwt.claims',$1,true), set_config('request.path',$2,true)`, [JSON.stringify({ sub: user, role, session_id: sesion }), path]);
  await tx.exec(`set local role ${role}`);
  await tx.query('select public.codigo_puerta()');
  return (await tx.query<{ r: Record<string, unknown> }>(sql)).rows[0]?.r;
});
const rpc = (user: string, sesion: string, fn: string, args = '') => api(user, sesion, `/rpc/${fn}`, `select public.${fn}(${args}) r`);
const datos = (user: string | null, sesion: string | null) => api(user, sesion, '/ingresos', `select '{"ok":true}'::jsonb r`);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema extensions; create extension pgcrypto schema extensions;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${A}'),('${B}');
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
    grant usage on schema auth, extensions, public to anon, authenticated, service_role;
    create function public.is_admin(p uuid) returns boolean language sql as $$ select p='${A}' $$;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  await db.exec(migracion);
}, 60000);

describe('Código de acceso en la base de datos', () => {
  it('sin código puesto todo sigue igual, y solo administración lo puede poner', async () => {
    expect(await datos(B, S3)).toEqual({ ok: true });
    expect(await rpc(B, S3, 'codigo_estado')).toEqual({ estado: 'abierto' });
    expect(await rpc(A, S1, 'codigo_estado')).toEqual({ estado: 'crear' });
    await expect(rpc(B, S3, 'codigo_crear', `'9052'`)).rejects.toThrow('Solo administración');
    for (const c of ['12', '1234', '0000', '12a4']) expect(await rpc(A, S1, 'codigo_crear', `'${c}'`)).toMatchObject({ ok: false, motivo: 'invalido' });
  });
  it('al ponerlo se cierra para todos hasta que lo escriben, en cada sesión', async () => {
    expect(await rpc(A, S1, 'codigo_crear', `'9052'`)).toMatchObject({ ok: true });
    expect(await datos(A, S1)).toEqual({ ok: true });
    await expect(datos(B, S3)).rejects.toThrow('codigo_requerido');
    await expect(datos(A, S2)).rejects.toThrow('codigo_requerido');
    await expect(datos(B, S1)).rejects.toThrow('codigo_requerido');
    expect(await datos(null, null)).toEqual({ ok: true });
    expect(await rpc(B, S3, 'codigo_estado')).toEqual({ estado: 'pedir', espera: 0 });
    expect(await rpc(A, S2, 'codigo_crear', `'8173'`)).toMatchObject({ ok: false, motivo: 'existe' });
    expect(await rpc(B, S3, 'codigo_abrir', `'9052'`)).toMatchObject({ ok: true });
    expect(await datos(B, S3)).toEqual({ ok: true });
  });
  it('5 fallos bloquean a esa persona, incluso con el código bueno, y no a las demás', async () => {
    await rpc(B, S3, 'codigo_cerrar');
    await expect(datos(B, S3)).rejects.toThrow('codigo_requerido');
    for (let i = 4; i > 0; i--) expect(await rpc(B, S3, 'codigo_abrir', `'0001'`)).toMatchObject({ motivo: 'mal', quedan: i });
    expect(await rpc(B, S3, 'codigo_abrir', `'0001'`)).toMatchObject({ motivo: 'espera', espera: 900 });
    expect(await rpc(B, S3, 'codigo_abrir', `'9052'`)).toMatchObject({ ok: false, motivo: 'espera' });
    expect(await rpc(A, S2, 'codigo_abrir', `'9052'`)).toMatchObject({ ok: true });
    await db.exec(`update acceso.intentos set bloqueado_hasta=now()-interval '1 second',fallos=9 where user_id='${B}'`);
    expect(await rpc(B, S3, 'codigo_abrir', `'0001'`)).toMatchObject({ motivo: 'espera', espera: 86400 });
    await db.exec(`delete from acceso.intentos`);
  });
  it('nadie lee el código y solo administración lo cambia', async () => {
    await rpc(B, S3, 'codigo_abrir', `'9052'`);
    await expect(api(B, S3, '/x', 'select hash r from acceso.codigo')).rejects.toThrow('permission denied');
    await expect(api(null, null, '/x', `select public.codigo_abrir('1') r`)).rejects.toThrow('permission denied');
    await expect(rpc(B, S3, 'codigo_cambiar', `'9052','8264'`)).rejects.toThrow('Solo administración');
    expect(await rpc(A, S1, 'codigo_cambiar', `'1111','8264'`)).toMatchObject({ motivo: 'mal' });
    expect(await rpc(A, S1, 'codigo_cambiar', `'9052','8264'`)).toMatchObject({ ok: true });
    await expect(datos(B, S3)).rejects.toThrow('codigo_requerido');
    await expect(datos(A, S2)).rejects.toThrow('codigo_requerido');
    expect(await datos(A, S1)).toEqual({ ok: true });
  });
  it('caduca solo', async () => {
    await db.exec(`update acceso.sesiones set caduca=now()-interval '1 second'`);
    await expect(datos(A, S1)).rejects.toThrow('codigo_requerido');
  });
});
