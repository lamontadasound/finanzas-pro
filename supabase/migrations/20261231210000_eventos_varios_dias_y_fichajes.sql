-- Eventos de varios días con su ubicación, paso a stock de lo de ESE día y fichajes trimestrales. Solo añade.
begin;
-- Último día (vacío = un solo día) y ubicación del evento, por si no es la de la ficha.
alter table public.ingresos add column if not exists fecha_fin text check (fecha_fin is null or (fecha_fin ~ '^\d{4}-\d{2}-\d{2}$' and fecha_fin > left(fecha_evento, 10)));
alter table public.ingresos add column if not exists ubicacion text check (length(ubicacion) <= 300);

-- Calendario: también el último día.
drop function if exists public.get_sound_calendar();
drop function if exists private.sound_calendar_projection();
create function private.sound_calendar_projection() returns table(id text, date text, title text, client text, type text, total numeric, status text, notes text, end_date text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
 select 'income:'||i.id,i.fecha_evento,i.concepto,i.cliente,i.tipo_evento,
 case when public.has_section_perm(auth.uid(),'montada_sound','ingresos','view') then i.total end,
 case when public.has_section_perm(auth.uid(),'montada_sound','ingresos','view') then i.estado_pago else '' end,
 case when public.has_section_perm(auth.uid(),'montada_sound','ingresos','view') then i.notas end,i.fecha_fin
 from public.ingresos i where i.linea_negocio='montada_sound' and auth.uid() is not null and public.has_section_perm(auth.uid(),'montada_sound','calendario','view')
 union all
 select 'event:'||e.id,e.fecha,e.nombre,e.cliente,e.tipo,
 case when public.has_section_perm(auth.uid(),'montada_sound','ingresos','view') then e.presupuesto end,e.estado,
 case when public.has_section_perm(auth.uid(),'montada_sound','ingresos','view') then e.notas end,null
 from public.eventos e where e.area='montada' and auth.uid() is not null and public.has_section_perm(auth.uid(),'montada_sound','calendario','view')
 and not exists(select 1 from public.ingresos i where i.linea_negocio='montada_sound' and i.evento_id=e.id);
$$;
revoke all on function private.sound_calendar_projection() from public, anon;
grant execute on function private.sound_calendar_projection() to authenticated;
create function public.get_sound_calendar() returns table(id text, date text, title text, client text, type text, total numeric, status text, notes text, end_date text)
language sql stable security invoker set search_path = public, pg_temp as $$select * from private.sound_calendar_projection()$$;
revoke all on function public.get_sound_calendar() from public, anon;
grant execute on function public.get_sound_calendar() to authenticated;

-- Fichajes de cada trimestre: el PDF se guarda en los documentos del trabajador y se envía solo cuando Julia da el OK.
create table if not exists public.fichajes_trimestre (
  id uuid primary key default gen_random_uuid(),
  trabajador_id uuid not null references public.trabajadores(id) on delete restrict,
  trimestre text not null check (trimestre ~ '^20\d{2}-T[1-4]$'),
  documento_id uuid references public.empresa_documentos(id) on delete set null,
  jornadas int not null default 0,
  minutos int not null default 0,
  abiertas int not null default 0,
  preparado_en timestamptz not null default now(),
  enviado_en timestamptz,
  enviado_a text,
  unique (trabajador_id, trimestre)
);
alter table public.fichajes_trimestre enable row level security;
revoke all on public.fichajes_trimestre from anon, authenticated;
grant select on public.fichajes_trimestre to authenticated;
grant all on public.fichajes_trimestre to service_role;
drop policy if exists fichajes_trimestre_admin on public.fichajes_trimestre;
create policy fichajes_trimestre_admin on public.fichajes_trimestre for select to authenticated using (public.is_admin((select auth.uid())));

-- ── Paso a stock ─────────────────────────────────────────────
-- La ficha y el lead solo cuentan si son de ese día: un cliente que repite puede ir a otro sitio.
-- Sin fecha en la ficha, valen si ese cliente no tiene más eventos. El contacto y el teléfono valen siempre.
create or replace function public.stock_datos(p_ingreso_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i public.ingresos; v_dia text; v_fin text; v_unico boolean; v_pal text[]; v_n text; c record; l record; p jsonb; k jsonb; v_pack text; v_notas text; v_lugar text; v_horas text[];
begin
  select * into i from public.ingresos where id = p_ingreso_id;
  if i.id is null then return null; end if;
  v_dia := left(i.fecha_evento, 10); v_fin := coalesce(i.fecha_fin, v_dia); v_n := lower(trim(i.cliente));
  v_pal := public.stock_palabras(i.cliente || ' ' || i.concepto);
  v_unico := not exists (select 1 from public.ingresos o where o.id <> i.id and o.linea_negocio = 'montada_sound'
    and (lower(trim(o.cliente)) = v_n or o.cliente_id = i.cliente_id));

  select x.telefono, s.contacto_nombre, s.ubicacion_evento, s.notas into c
    from public.clientes x left join public.crm_sound_clientes s on s.cliente_id = x.id and s.eliminado_en is null
    where case when i.cliente_id is not null then x.id = i.cliente_id else lower(trim(x.nombre)) = v_n end
    order by (s.fecha_evento::text between v_dia and v_fin) desc nulls last, (coalesce(x.telefono, '') = '') limit 1;
  if not exists (select 1 from public.crm_sound_clientes s join public.clientes x on x.id = s.cliente_id
      where s.eliminado_en is null and s.ubicacion_evento is not distinct from c.ubicacion_evento
        and case when i.cliente_id is not null then x.id = i.cliente_id else lower(trim(x.nombre)) = v_n end
        and (s.fecha_evento::text between v_dia and v_fin or (s.fecha_evento is null and v_unico))) then
    c.ubicacion_evento := null; c.notas := null;
  end if;
  select x.telefono, x.zona, x.notas, x.invitados, x.servicios_ofrecidos into l from public.sound_leads x
    where not coalesce(x.eliminado, false)
      and (x.fecha_evento::text between v_dia and v_fin or (x.fecha_evento is null and v_unico))
      and (lower(trim(x.nombre)) = v_n or (x.fecha_evento is not null and x.estado = 'convertido' and public.stock_palabras(x.nombre) && v_pal))
    order by (lower(trim(x.nombre)) = v_n) desc, x.created_at desc limit 1;
  select x.contenido into p from public.presupuestos x
    where x.contenido ->> 'estado' = 'aceptado' and public.stock_fecha(x.contenido ->> 'fechaEvento') between v_dia and v_fin
      and public.stock_palabras((x.contenido ->> 'cliente') || ' ' || (x.contenido ->> 'titulo')) && v_pal
    order by x.numero desc limit 1;
  select coalesce(x.contenido -> 'ev', x.contenido -> 'cas') into k from public.sound_contracts x
    where x.contenido ->> 'fecha' between v_dia and v_fin and public.stock_palabras(x.contenido ->> 'cliente') && v_pal
    order by x.updated_at desc limit 1;

  -- Lo contratado: presupuesto aceptado y, si no hay, el contrato.
  select string_agg('• ' || trim(coalesce(nullif(e ->> 'cantidad', '1') || ' x ', '') || btrim(regexp_replace(e ->> 'descripcion', '\s+', ' ', 'g')))
      || coalesce(': ' || nullif(trim(both ' ,' from regexp_replace(e ->> 'detalle', '\s*(\r?\n)+\s*[*-]?\s*|^\s*[*-]\s*', ', ', 'g')), ''), ''), chr(10) order by n)
    into v_pack from jsonb_array_elements(case when jsonb_typeof(p -> 'conceptos') = 'array' then p -> 'conceptos' else '[]' end) with ordinality r(e, n);
  v_pack := public.stock_limpia(coalesce(v_pack, k ->> 'servicios'));

  v_lugar := coalesce(nullif(trim(i.ubicacion), ''), nullif(trim(c.ubicacion_evento), ''), nullif(trim(k ->> 'recinto'), ''), nullif(trim(l.zona), ''),
    (regexp_match(coalesce(i.notas, '') || chr(10) || coalesce(l.notas, '') || chr(10) || coalesce(c.notas, ''), 'ubicaci[oó]n\s*:\s*([^\n]+)', 'i'))[1],
    (regexp_match(p ->> 'titulo', '\(([^)]+)\)'))[1], (regexp_match(i.concepto, '\(([^)]+)\)'))[1],
    (regexp_match(p ->> 'fechaEvento', '20[0-9]{2}\s*(?:-|en\M)?\s*([[:alpha:]][^)]*)'))[1]);
  v_horas := regexp_match(k ->> 'servicio', '([0-9]{1,2}:[0-9]{2})\s*-\s*([0-9]{1,2}:[0-9]{2})');

  v_notas := concat_ws(chr(10) || chr(10),
    'CONTRATADO' || chr(10) || v_pack,
    'DATOS DEL CLIENTE' || chr(10) || nullif(concat_ws(chr(10), public.stock_limpia(c.notas), public.stock_limpia(l.notas),
      'Invitados: ' || l.invitados, 'Servicio: ' || nullif(array_to_string(l.servicios_ofrecidos, ', '), '')), ''),
    'CONTRATO' || chr(10) || nullif(concat_ws(chr(10), 'Personal: ' || nullif(trim(k ->> 'personal'), ''), 'Duración: ' || nullif(trim(k ->> 'duracion'), ''),
      'Pruebas: ' || nullif(trim(k ->> 'pruebas'), ''), 'Accesos: ' || nullif(trim(k ->> 'accesos'), ''), 'Asistentes: ' || nullif(trim(k ->> 'tipoYAsistentes'), '')), ''),
    public.stock_limpia(i.notas));

  return jsonb_strip_nulls(jsonb_build_object(
    'name', trim(i.concepto), 'date', v_dia, 'end_date', i.fecha_fin, 'type', i.tipo_evento, 'client', trim(i.cliente),
    'contact', coalesce(nullif(trim(k ->> 'interlocutor'), ''), nullif(trim(c.contacto_nombre), ''), case when not coalesce(i.empresa, false) then trim(i.cliente) end),
    'phone', coalesce(nullif(trim(c.telefono), ''), nullif(trim(k ->> 'telefono'), ''), nullif(trim(l.telefono), '')),
    'location', trim(v_lugar), 'start', lpad(v_horas[1], 5, '0'), 'end', lpad(v_horas[2], 5, '0'),
    'setup', lpad((regexp_match(k ->> 'montaje', '^\s*([0-9]{1,2}:[0-9]{2})'))[1], 5, '0'),
    'dismantle', lpad((regexp_match(k ->> 'desmontaje', '^\s*([0-9]{1,2}:[0-9]{2})'))[1], 5, '0'),
    'packs', concat_ws(chr(10), v_pack, public.stock_limpia(c.notas), public.stock_limpia(l.notas)), 'notes', v_notas));
end $$;

-- Vuelve a mandar un evento que ya pasó a stock. Allí solo se cambian fecha y ubicación, y nunca lo puesto a mano.
create or replace function public.stock_reenviar(p_ingreso_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.stock_envios set hecho = false, creado = now(), respuesta = null where ingreso_id = p_ingreso_id;
  if found then perform public.stock_enviar(p_ingreso_id); end if;
exception when others then
  raise warning 'stock_reenviar: %', sqlerrm;  -- nunca impide guardar
end $$;
create or replace function public.stock_ingreso_cambia() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.linea_negocio = 'montada_sound' and coalesce(new.fecha_fin, left(new.fecha_evento, 10)) >= to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD') then
    perform public.stock_reenviar(new.id);
  end if;
  return null;
end $$;
drop trigger if exists zz_stock_ingreso_cambia on public.ingresos;
create trigger zz_stock_ingreso_cambia after update on public.ingresos for each row
  when ((old.fecha_evento, old.fecha_fin, old.ubicacion, old.cliente_id) is distinct from (new.fecha_evento, new.fecha_fin, new.ubicacion, new.cliente_id))
  execute function public.stock_ingreso_cambia();
-- Al poner la ubicación o la fecha en la ficha del cliente, llega a su evento de ese día.
create or replace function public.stock_ficha_cambia() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id text;
begin
  if coalesce(trim(new.ubicacion_evento), '') <> '' then
    for v_id in select i.id from public.ingresos i where i.cliente_id = new.cliente_id and i.linea_negocio = 'montada_sound'
        and left(i.fecha_evento, 10) >= to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD')
        and (new.fecha_evento is null or new.fecha_evento::text between left(i.fecha_evento, 10) and coalesce(i.fecha_fin, left(i.fecha_evento, 10))) loop
      perform public.stock_reenviar(v_id);
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists zz_stock_ficha_cambia on public.crm_sound_clientes;
create trigger zz_stock_ficha_cambia after update on public.crm_sound_clientes for each row
  when ((old.ubicacion_evento, old.fecha_evento) is distinct from (new.ubicacion_evento, new.fecha_evento))
  execute function public.stock_ficha_cambia();
revoke all on function public.stock_datos(text), public.stock_reenviar(text), public.stock_ingreso_cambia(), public.stock_ficha_cambia() from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
