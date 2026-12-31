import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { Btn, Chips, Field, FormGroup, PageHeader, Pill, Segmented } from '../../components/kit';
import { Modal } from '../../components/ui/Modal';
import { PagosTrabajador } from '../../components/empresa/PagosTrabajador';
import { impuestosDe, pagosDeTrabajador, resumenPagos } from '../../lib/trabajadores';
import { fmt } from '../../utils/helpers';
import { FichajesTrimestre } from '../../components/empresa/FichajesTrimestre';
import { Documentos } from '../../components/empresa/Documentos';
import { ContratoTrabajadorForm } from '../../components/empresa/ContratoTrabajadorForm';
import { CATEGORIAS_TRABAJADOR } from '../../lib/empresaDocs';
import { RELACIONES, TIPOS_CONTRATO_T, contratoTrabajadorPdf, nuevoContratoTrabajador, nuevoTrabajador, validarContratoTrabajador, type ContratoTrabajador, type Relacion, type Trabajador } from '../../lib/contratoTrabajador';
import { supabase } from '../../lib/supabase';
import { resolverEmisorParaLinea } from '../../lib/facturacion';
import { useStore } from '../../store/useStore';
import { useConfirmStore } from '../../store/useConfirmStore';

type FilaContrato = { id: string; trabajador_id: string; titulo: string; contenido: ContratoTrabajador; created_at: string };
type Ficha = Omit<Trabajador, 'id'> & { id?: string };
const fecha = (f: string) => new Date(f.length === 10 ? `${f}T12:00:00` : f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const mal = 'No se ha podido guardar. Vuelve a intentarlo.';

/** Trabajadores de La Montada: ficha, contratos y documentos. Solo administración. */
export function MontadaTrabajadores() {
  const confirm = useConfirmStore((s) => s.show);
  const emisores = useStore((s) => s.emisores), mapa = useStore((s) => s.proyectoEmisorMap), emisor = resolverEmisorParaLinea(emisores, mapa, 'montada_sound');
  const [lista, setLista] = useState<Trabajador[] | null>(null), [contratos, setContratos] = useState<FilaContrato[]>([]);
  const [error, setError] = useState(''), [errorForm, setErrorForm] = useState(''), [busy, setBusy] = useState(false);
  const [ficha, setFicha] = useState<Ficha | null>(null), [vista, setVista] = useState<'datos' | 'contratos' | 'documentos' | 'pagos'>('datos');
  const [con, setCon] = useState<{ id?: string; data: ContratoTrabajador } | null>(null);
  const gastos = useStore((s) => s.gastos), gastosEvento = useStore((s) => s.gastosEvento), ingresos = useStore((s) => s.ingresos);
  const hoy = new Date().toLocaleDateString('en-CA');
  const cargar = useCallback(async () => {
    const [t, c] = await Promise.all([supabase.from('trabajadores').select('*').order('nombre'), supabase.from('trabajador_contratos').select('*').order('created_at', { ascending: false })]);
    if (t.error || c.error) { setError('No se han podido cargar los trabajadores.'); setLista((x) => x ?? []); return; }
    setError(''); setLista(t.data as Trabajador[]); setContratos(c.data as FilaContrato[]);
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);
  const set = <K extends keyof Ficha>(k: K, x: Ficha[K]) => setFicha((f) => f && { ...f, [k]: x });
  const abrir = (t: Trabajador | null) => { setErrorForm(''); setVista('datos'); setFicha(t ? { ...t } : nuevoTrabajador()); };
  const guardar = async () => {
    if (!ficha) return;
    if (!ficha.nombre.trim()) { setErrorForm('Escribe el nombre.'); return; }
    if (ficha.alta && ficha.baja && ficha.baja < ficha.alta) { setErrorForm('La baja es anterior al alta.'); return; }
    setBusy(true); setErrorForm('');
    const { id, nombre, relacion, puesto, dni, nacimiento, nacionalidad, direccion, email, telefono, num_ss, iban, alta, baja, notas, iva, retencion } = ficha;
    const datos = { nombre: nombre.trim(), relacion, puesto, dni, nacimiento: nacimiento || null, nacionalidad, direccion, email, telefono, num_ss, iban, alta: alta || null, baja: baja || null, notas, iva: relacion === 'autonomo' || relacion === 'sl' ? iva ?? 21 : null, retencion: relacion === 'autonomo' ? impuestosDe({ relacion, iva, retencion }).retencion : null };
    const r = id ? await supabase.from('trabajadores').update(datos).eq('id', id).select('*').single() : await supabase.from('trabajadores').insert(datos).select('*').single();
    setBusy(false);
    if (r.error) { setErrorForm(mal); return; }
    await cargar();
    if (id) setFicha(null); else { setFicha(r.data as Trabajador); setVista('contratos'); }
  };
  const borrar = () => ficha?.id && confirm(`¿Borrar a ${ficha.nombre}? No se puede recuperar. Si ya no trabaja, es mejor ponerle fecha de baja.`, async () => {
    const r = await supabase.from('trabajadores').delete().eq('id', ficha.id!);
    if (r.error) setErrorForm(r.error.code === '23503' ? 'Tiene contratos, documentos o pagos guardados. Ponle fecha de baja, o borra antes esos papeles.' : 'No se ha podido borrar.');
    else { setFicha(null); await cargar(); }
  });
  const pdf = (c: ContratoTrabajador) => contratoTrabajadorPdf(c, { razonSocial: emisor?.razonSocial ?? '', nif: emisor?.nifCif ?? '', direccion: emisor?.direccionFiscal ?? '' }).save(`Contrato ${c.nombre.trim()}.pdf`);
  const guardarContrato = async (descargar: boolean) => {
    if (!con || !ficha?.id) return;
    const e = validarContratoTrabajador(con.data); if (e) { setErrorForm(e); return; }
    setBusy(true); setErrorForm('');
    const fila = { trabajador_id: ficha.id, titulo: `${TIPOS_CONTRATO_T[con.data.tipo]} · ${con.data.puesto.trim() || con.data.nombre.trim()}`, contenido: con.data, updated_at: new Date().toISOString() };
    const r = con.id ? await supabase.from('trabajador_contratos').update(fila).eq('id', con.id) : await supabase.from('trabajador_contratos').insert(fila);
    setBusy(false);
    if (r.error) { setErrorForm(mal); return; }
    if (descargar) pdf(con.data);
    setCon(null); await cargar();
  };
  const borrarContrato = (c: FilaContrato) => confirm(`¿Borrar el contrato «${c.titulo}»? No se puede recuperar.`, async () => { const r = await supabase.from('trabajador_contratos').delete().eq('id', c.id); if (r.error) setErrorForm('No se ha podido borrar.'); await cargar(); });
  const input = (k: 'nombre' | 'puesto' | 'dni' | 'nacionalidad' | 'direccion' | 'email' | 'telefono' | 'num_ss' | 'iban', label: string, wide = false) => <Field label={label} wide={wide}><input className="input-form" autoComplete="off" value={ficha?.[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>;
  const dia = (k: 'nacimiento' | 'alta' | 'baja', label: string) => <Field label={label}><input type="date" className="input-form" value={ficha?.[k] ?? ''} onChange={(e) => set(k, e.target.value || null)} /></Field>;
  const pct = (k: 'iva' | 'retencion', label: string, normal: number, max: number) => <Field label={label}><input type="number" inputMode="decimal" min="0" max={max} step="0.5" className="input-form num" placeholder={String(normal)} value={ficha?.[k] ?? ''} onChange={(e) => set(k, e.target.value === '' ? null : Math.min(max, Math.max(0, Number(e.target.value))))} /></Field>;
  const relacion = ficha && <div className="field field-wide"><Chips<Relacion> label="Relación" value={ficha.relacion} onChange={(x) => set('relacion', x)} options={(Object.keys(RELACIONES) as Relacion[]).map((x) => ({ value: x, label: RELACIONES[x] }))} /></div>;
  const suyos = contratos.filter((c) => c.trabajador_id === ficha?.id), alerta = errorForm && <div role="alert" className="banner banner-danger mb-3">{errorForm}</div>;
  const nuevoContrato = () => { if (!ficha) return; setErrorForm(''); setCon({ data: nuevoContratoTrabajador({ ...ficha }, contratos[0]?.contenido.firmante ?? '') }); };

  return <div>
    <PageHeader title="Trabajadores"><Btn variant="primary" onClick={() => abrir(null)}><Plus size={16} strokeWidth={2.4} />Trabajador</Btn></PageHeader>
    <p className="text-[13px] text-ink-3 -mt-2 mb-4">Solo lo ve la administración de la app.</p>
    {error && <div role="alert" className="banner banner-danger mb-4">{error}<button className="ml-auto underline" onClick={() => void cargar()}>Reintentar</button></div>}
    {!lista ? <p className="text-ink-3 text-[14px]">Cargando…</p> : !lista.length ? <p className="text-ink-3 text-[14px]">Añade a la primera persona del equipo. Después podrás hacerle el contrato y guardar sus papeles.</p>
      : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{lista.map((t) => { const n = contratos.filter((c) => c.trabajador_id === t.id).length, r = resumenPagos(pagosDeTrabajador(t.id, { gastos, gastosEvento, ingresos })), deBaja = !!t.baja && t.baja < hoy; return <button key={t.id} type="button" className="widget tile p-5 text-left" onClick={() => abrir(t)}>
        <b className="block text-[16px]">{t.nombre}</b><span className="block text-[13.5px] text-ink-3">{t.puesto || 'Sin puesto'}</span>
        <span className="flex flex-wrap gap-2 mt-3"><Pill tone={deBaja ? 'neutral' : 'positive'}>{deBaja ? `Baja ${fecha(t.baja!)}` : RELACIONES[t.relacion]}</Pill><Pill tone={n ? 'info' : 'warning'}>{n ? `${n} ${n === 1 ? 'contrato' : 'contratos'}` : 'Sin contrato'}</Pill></span>
        {(r.pagado > 0 || r.pendiente > 0) && <span className="block text-[13.5px] mt-3">Pagado <b className="num">{fmt(r.pagado)}</b>{r.pendiente > 0 && <> · pendiente <b className="num">{fmt(r.pendiente)}</b></>}</span>}
      </button>; })}</div>}
    {!!lista?.length && <FichajesTrimestre trabajadores={lista} onFicha={abrir} />}

    <Modal isOpen={!!ficha && !con} onClose={() => !busy && setFicha(null)} title={ficha?.id ? ficha.nombre : 'Nuevo trabajador'} size="xl">{ficha && <div>
      {ficha.id && <div className="mb-4"><Segmented id="trabajador-vista" value={vista} onChange={(x) => { setErrorForm(''); setVista(x); }} options={[{ value: 'datos' as const, label: 'Datos' }, { value: 'contratos' as const, label: 'Contratos' }, { value: 'documentos' as const, label: 'Documentos' }, { value: 'pagos' as const, label: 'Pagos' }]} /></div>}
      {alerta}
      {vista === 'datos' && <form onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        <FormGroup title="Persona">{relacion}{input('nombre', ficha.relacion === 'sl' ? 'Razón social' : 'Nombre completo', true)}{input('puesto', 'Puesto')}{input('dni', ficha.relacion === 'sl' ? 'CIF' : 'DNI / NIE')}{ficha.relacion !== 'sl' && <>{dia('nacimiento', 'Fecha de nacimiento')}{input('nacionalidad', 'Nacionalidad')}</>}{input('telefono', 'Teléfono')}{input('email', 'Email')}{input('direccion', 'Domicilio', true)}</FormGroup>
        <FormGroup title="Datos de pago y fechas">{(ficha.relacion === 'autonomo' || ficha.relacion === 'sl') && pct('iva', 'IVA (%)', 21, 21)}{ficha.relacion === 'autonomo' && pct('retencion', 'IRPF (%)', 7, 50)}
          {dia('alta', 'Empieza')}{dia('baja', 'Termina')}{ficha.relacion !== 'sl' && input('num_ss', 'Nº Seguridad Social')}{input('iban', 'Cuenta (IBAN)')}
          <Field label="Notas" wide><textarea className="input-form" rows={2} maxLength={4000} value={ficha.notas} onChange={(e) => set('notas', e.target.value)} /></Field></FormGroup>
        <div className="sheet-actions">{ficha.id && <Btn type="button" variant="danger" size="lg" disabled={busy} onClick={borrar}>Borrar</Btn>}<Btn type="submit" variant="primary" size="lg" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn></div>
      </form>}
      {vista === 'contratos' && <div className="space-y-4">
        <Btn type="button" variant="primary" onClick={nuevoContrato}><Plus size={15} />Hacer contrato</Btn>
        {!suyos.length ? <p className="text-ink-3 text-[14px]">Sin contratos todavía.</p> : <div className="widget">{suyos.map((c) => <div key={c.id} className="list-row">
          <button type="button" className="list-main text-left" onClick={() => { setErrorForm(''); setCon({ id: c.id, data: { ...nuevoContratoTrabajador({ ...ficha }), ...c.contenido } }); }}><b className="font-medium">{c.titulo}</b><small>Hecho el {fecha(c.created_at)}</small></button>
          <button type="button" className="btn btn-ghost" aria-label={`Descargar ${c.titulo}`} onClick={() => pdf(c.contenido)}><Download size={16} /></button><button type="button" className="btn btn-ghost" aria-label={`Borrar ${c.titulo}`} onClick={() => borrarContrato(c)}><Trash2 size={16} /></button>
        </div>)}</div>}
        <p className="text-[12.5px] text-ink-3">Cuando esté firmado, súbelo en «Documentos» → Contrato firmado.</p>
      </div>}
      {vista === 'pagos' && ficha.id && <PagosTrabajador t={{ id: ficha.id, nombre: ficha.nombre, relacion: ficha.relacion, iva: ficha.iva, retencion: ficha.retencion }} />}
      {vista === 'documentos' && ficha.id && <Documentos trabajadorId={ficha.id} categorias={CATEGORIAS_TRABAJADOR} puedeSubir puedeBorrar />}
    </div>}</Modal>

    <Modal isOpen={!!con} onClose={() => !busy && setCon(null)} title={con?.id ? 'Contrato' : 'Nuevo contrato'} size="xl">{con && <form onSubmit={(e) => { e.preventDefault(); void guardarContrato(false); }}>
      <p className="text-[13.5px] text-ink-3 mb-3">Es un borrador: pásaselo a la gestoría antes de firmar. Ella hace el alta en la Seguridad Social antes de que empiece a trabajar y lo comunica al SEPE. Lo que dejes vacío sale como línea en blanco.</p>
      {alerta}
      <ContratoTrabajadorForm value={con.data} onChange={(data) => setCon({ ...con, data })} />
      <div className="sheet-actions"><Btn type="submit" size="lg" disabled={busy}>Guardar</Btn><Btn type="button" variant="primary" size="lg" disabled={busy} onClick={() => void guardarContrato(true)}><Download size={16} />Guardar y descargar PDF</Btn></div>
    </form>}</Modal>
  </div>;
}
