import { Chips, Field, FormGroup } from '../kit';
import { NumInput } from '../contratos/campos';
import { TIPOS_CONTRATO_T, type ContratoTrabajador, type TipoContratoT } from '../../lib/contratoTrabajador';

export function ContratoTrabajadorForm({ value: c, onChange }: { value: ContratoTrabajador; onChange: (c: ContratoTrabajador) => void }) {
  const set = <K extends keyof ContratoTrabajador>(k: K, x: ContratoTrabajador[K]) => onChange({ ...c, [k]: x });
  const txt = (k: 'firmante' | 'nombre' | 'dni' | 'domicilio' | 'numSS' | 'iban' | 'puesto' | 'funciones' | 'grupo' | 'convenio' | 'centro' | 'causa' | 'llamamiento' | 'horario' | 'prueba' | 'otros' | 'lugarFirma', label: string, o: { wide?: boolean; placeholder?: string; rows?: number } = {}) =>
    <Field label={label} wide={o.wide}>{o.rows ? <textarea className="input-form" rows={o.rows} placeholder={o.placeholder} value={c[k]} onChange={(e) => set(k, e.target.value)} /> : <input className="input-form" placeholder={o.placeholder} value={c[k]} onChange={(e) => set(k, e.target.value)} />}</Field>;
  const dia = (k: 'inicio' | 'fin' | 'fechaFirma', label: string) => <Field label={label}><input type="date" className="input-form" value={c[k]} onChange={(e) => set(k, e.target.value)} /></Field>;
  const servicios = c.tipo === 'servicios';
  return <div className="space-y-1">
    <FormGroup title="Tipo de contrato"><div className="field field-wide"><Chips<TipoContratoT> label="Tipo de contrato" value={c.tipo} onChange={(tipo) => onChange({ ...c, tipo, periodo: tipo === 'servicios' ? 'servicio' : c.periodo === 'servicio' ? 'anual' : c.periodo })} options={(Object.keys(TIPOS_CONTRATO_T) as TipoContratoT[]).map((x) => ({ value: x, label: TIPOS_CONTRATO_T[x] }))} />
      {servicios && <span className="field-hint">Solo si de verdad trabaja por su cuenta: con su horario, su material y otros clientes. Si trabaja como uno más del equipo, tiene que ir en nómina.</span>}</div></FormGroup>
    <FormGroup title="Trabajador">{txt('nombre', 'Nombre completo', { wide: true })}{txt('dni', 'DNI / NIE')}{!servicios && txt('numSS', 'Nº Seguridad Social')}{txt('domicilio', 'Domicilio', { wide: true })}{txt('iban', 'Cuenta para el pago (IBAN)', { wide: true })}</FormGroup>
    <FormGroup title="Trabajo">{txt('puesto', servicios ? 'Servicio' : 'Puesto', { placeholder: 'Técnico de sonido' })}{!servicios && txt('grupo', 'Grupo profesional', { placeholder: 'Según convenio' })}{txt('funciones', 'Funciones', { wide: true, rows: 2 })}{!servicios && <>{txt('centro', 'Centro de trabajo', { wide: true })}{txt('convenio', 'Convenio colectivo', { wide: true, placeholder: 'Te lo dice la gestoría' })}</>}</FormGroup>
    <FormGroup title="Fechas">{dia('inicio', 'Empieza')}{(c.tipo === 'temporal' || servicios) && dia('fin', servicios ? 'Termina (si tiene fin)' : 'Termina')}
      {(c.tipo === 'temporal' || c.tipo === 'fijo_discontinuo') && txt('causa', c.tipo === 'temporal' ? 'Por qué es temporal' : 'Actividad y periodos', { wide: true, rows: 2, placeholder: c.tipo === 'temporal' ? 'Aumento de eventos en la campaña de…' : 'Temporada de bodas, de mayo a octubre' })}
      {c.tipo === 'fijo_discontinuo' && txt('llamamiento', 'Cómo se le avisa', { wide: true, placeholder: 'Por correo electrónico' })}
      {servicios ? <Field label="Preaviso (días)"><NumInput value={c.preaviso} step="1" onChange={(n) => set('preaviso', n ?? 0)} /></Field> : txt('prueba', 'Periodo de prueba', { placeholder: 'Según convenio' })}</FormGroup>
    {!servicios && <FormGroup title="Jornada"><div className="field"><span className="field-label">Jornada</span><Chips label="Jornada" value={c.jornada} onChange={(x) => set('jornada', x)} options={[{ value: 'completa', label: 'Completa' }, { value: 'parcial', label: 'Parcial' }]} /></div>
      <Field label="Horas a la semana"><NumInput value={c.horas} step="0.5" onChange={(n) => set('horas', n)} /></Field>{txt('horario', 'Reparto de horas', { wide: true })}<Field label="Vacaciones (días naturales)"><NumInput value={c.vacaciones} step="1" onChange={(n) => set('vacaciones', n ?? 0)} /></Field></FormGroup>}
    <FormGroup title="Dinero"><Field label={servicios ? 'Importe sin IVA (€)' : 'Salario bruto (€)'}><NumInput value={c.salario} onChange={(n) => set('salario', n)} /></Field>
      <div className="field"><span className="field-label">Cada cuánto</span><Chips label="Cada cuánto" value={c.periodo} onChange={(x) => set('periodo', x)} options={[{ value: 'anual', label: 'Al año' }, { value: 'mensual', label: 'Al mes' }, ...(servicios ? [{ value: 'servicio' as const, label: 'Por servicio' }] : [])]} /></div>
      {!servicios && <div className="field"><span className="field-label">Pagas</span><Chips label="Pagas" value={c.pagas} onChange={(x) => set('pagas', x)} options={[{ value: 12, label: '12' }, { value: 14, label: '14' }]} /></div>}</FormGroup>
    <FormGroup title="Firma">{txt('firmante', 'Quién firma por La Montada')}{txt('lugarFirma', 'Lugar')}{dia('fechaFirma', 'Fecha de firma')}{txt('otros', 'Otros acuerdos', { wide: true, rows: 3 })}</FormGroup>
  </div>;
}
