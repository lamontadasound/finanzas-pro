// Contratos de trabajo y de colaboración de La Montada. Es un borrador para revisar con la gestoría:
// el alta en la Seguridad Social y la comunicación al SEPE las hace ella.
import { BLANCO, BROWN, euros, fechaLarga, nuevoDocContrato, parteMontada, v, type EmisorContrato } from './contratoPdfKit';

export type TipoContratoT = 'indefinido' | 'temporal' | 'fijo_discontinuo' | 'servicios';
export const TIPOS_CONTRATO_T: Record<TipoContratoT, string> = { indefinido: 'Indefinido', temporal: 'Temporal', fijo_discontinuo: 'Fijo discontinuo', servicios: 'Autónomo o SL' };
export type Relacion = 'autonomo' | 'sl' | 'laboral' | 'socio';
export const RELACIONES: Record<Relacion, string> = { autonomo: 'Autónomo', sl: 'SL', laboral: 'Alta', socio: 'Socio' };
export interface Trabajador { id: string; nombre: string; relacion: Relacion; puesto: string; dni: string; nacimiento: string | null; nacionalidad: string; direccion: string; email: string; telefono: string; num_ss: string; iban: string; alta: string | null; baja: string | null; notas: string;
  /** IVA e IRPF de sus facturas (%). Vacío = lo habitual: 21 y, si es autónomo, 7. */
  iva: number | null; retencion: number | null }
export const nuevoTrabajador = (): Omit<Trabajador, 'id'> => ({ nombre: '', relacion: 'autonomo', puesto: '', dni: '', nacimiento: null, nacionalidad: 'Española', direccion: '', email: '', telefono: '', num_ss: '', iban: '', alta: null, baja: null, notas: '', iva: null, retencion: null });

export interface ContratoTrabajador {
  tipo: TipoContratoT; firmante: string;
  nombre: string; dni: string; domicilio: string; numSS: string; iban: string;
  puesto: string; funciones: string; grupo: string; convenio: string; centro: string;
  inicio: string; fin: string; causa: string; llamamiento: string;
  jornada: 'completa' | 'parcial'; horas?: number; horario: string;
  salario?: number; periodo: 'anual' | 'mensual' | 'servicio'; pagas: number;
  prueba: string; vacaciones: number; preaviso: number;
  otros: string; lugarFirma: string; fechaFirma: string;
  /** Un solo contrato para todos los eventos; el precio se acuerda en cada uno. */
  todos?: boolean;
  /** La otra parte es una sociedad: `nombre` es su razón social y `dni` su CIF. */
  sociedad?: boolean; representante?: string;
}
const CAUSA_EVENTOS = 'montaje, atención técnica y desmontaje de los eventos que La Montada contrate, en las fechas de cada evento';
export const nuevoContratoTrabajador = (t: Pick<Trabajador, 'nombre' | 'dni' | 'direccion' | 'num_ss' | 'iban' | 'puesto' | 'alta' | 'relacion'>, firmante = ''): ContratoTrabajador => ({
  tipo: t.relacion === 'autonomo' || t.relacion === 'sl' ? 'servicios' : 'fijo_discontinuo', firmante, todos: true, sociedad: t.relacion === 'sl', representante: '',
  nombre: t.nombre, dni: t.dni, domicilio: t.direccion, numSS: t.num_ss, iban: t.iban,
  puesto: t.puesto, funciones: '', grupo: '', convenio: '', centro: '', inicio: t.alta ?? '', fin: '', causa: t.relacion === 'autonomo' || t.relacion === 'sl' ? '' : CAUSA_EVENTOS, llamamiento: t.relacion === 'autonomo' || t.relacion === 'sl' ? '' : 'por correo electrónico o WhatsApp',
  jornada: 'completa', horas: 40, horario: '', salario: undefined, periodo: t.relacion === 'autonomo' || t.relacion === 'sl' ? 'servicio' : 'anual', pagas: 14,
  prueba: '', vacaciones: 30, preaviso: 15, otros: '', lugarFirma: 'Pozuelo de Alarcón', fechaFirma: '',
});
export function validarContratoTrabajador(c: ContratoTrabajador): string | null {
  if (!c.nombre.trim()) return 'Falta el nombre del trabajador.';
  if (c.tipo === 'temporal' && !c.causa.trim()) return 'Un contrato temporal tiene que explicar por qué es temporal.';
  if (c.fin && c.inicio && c.fin < c.inicio) return 'La fecha de fin es anterior a la de inicio.';
  if (c.tipo !== 'servicios' && c.vacaciones < 30) return 'Las vacaciones no pueden bajar de 30 días naturales al año.';
  if (c.salario !== undefined && c.salario < 0) return 'El importe no puede ser negativo.';
  return null;
}
const PERIODO = { anual: 'brutos al año', mensual: 'brutos al mes', servicio: 'por servicio' } as const;
const fecha = (f: string) => (f ? fechaLarga(f) : BLANCO), importe = (n?: number) => (n ? euros(n) : BLANCO);

export function clausulasTrabajador(c: ContratoTrabajador): { titulo: string; parrafos: string[] }[] {
  const el = c.sociedad ? 'La Empresa colaboradora' : 'El Profesional', marco = c.tipo === 'servicios' && !!c.todos;
  const lista: [string, string[]][] = c.tipo === 'servicios' ? [
    ['OBJETO', [`${el} prestará a La Montada servicios de ${v(c.puesto)}${c.funciones.trim() ? `: ${c.funciones.trim()}` : ''}. Trabaja por cuenta propia, organiza su actividad con autonomía y puede prestar servicios a otros clientes. Este contrato no crea relación laboral.`,
      ...(marco ? ['Este contrato vale para todos los eventos que La Montada le encargue mientras esté vigente. Cada encargo se confirma por escrito (sirve correo electrónico o WhatsApp) con la fecha, el lugar, el horario, el trabajo y el precio. Ninguna de las partes está obligada a ofrecer ni a aceptar un número mínimo de eventos.'] : [])]],
    ['DURACIÓN', [`Empieza el ${fecha(c.inicio)}${c.fin ? ` y termina el ${fecha(c.fin)}` : ' y sigue vigente hasta que una de las partes lo dé por terminado'}. Cualquiera puede terminarlo avisando por escrito con ${c.preaviso} días de antelación, sin dejar sin atender los servicios ya confirmados.`]],
    ['PRECIO Y PAGO', [marco && !c.salario ? `La Montada pagará el precio acordado en cada evento, impuestos indirectos aparte, contra factura correcta${c.sociedad ? '' : ' con la retención que corresponda'}. El pago se hará por transferencia a la cuenta ${v(c.iban)}.` : `La Montada pagará ${importe(c.salario)} ${c.periodo === 'anual' ? 'al año' : c.periodo === 'mensual' ? 'al mes' : 'por servicio'}, impuestos indirectos aparte, contra factura correcta${c.sociedad ? '' : ' con la retención que corresponda'}. El pago se hará por transferencia a la cuenta ${v(c.iban)}.`]],
    [c.sociedad ? 'OBLIGACIONES DE LA EMPRESA' : 'OBLIGACIONES DEL PROFESIONAL', [`${el} está dado de alta en Hacienda y en la Seguridad Social, al corriente de pago y con los seguros que exija su actividad, y lo acreditará cuando La Montada se lo pida. Responde de su propio material y cumple las normas de prevención del recinto.${c.sociedad ? ' Tiene a su personal de alta y con la formación de prevención al día.' : ''}`]],
  ] : [
    ['PUESTO', [`El Trabajador prestará servicios como ${v(c.puesto)}${c.grupo.trim() ? `, grupo profesional ${c.grupo.trim()}` : ''}${c.funciones.trim() ? `, con estas funciones: ${c.funciones.trim()}` : ''}. Centro de trabajo: ${v(c.centro)}, con desplazamiento a los lugares donde se celebren los eventos o montajes.`]],
    ['DURACIÓN', [
      c.tipo === 'indefinido' ? `El contrato es indefinido y empieza el ${fecha(c.inicio)}.`
        : c.tipo === 'temporal' ? `El contrato es temporal por circunstancias de la producción (artículo 15 del Estatuto de los Trabajadores). Empieza el ${fecha(c.inicio)} y termina el ${fecha(c.fin)}. Causa, circunstancias concretas y relación con la duración: ${v(c.causa)}.`
          : `El contrato es indefinido fijo discontinuo (artículo 16 del Estatuto de los Trabajadores) y empieza el ${fecha(c.inicio)}. Actividad y periodos estimados: ${v(c.causa)}. Llamamiento: ${v(c.llamamiento)}, por escrito y con la antelación que marque el convenio.`,
      `Periodo de prueba: ${v(c.prueba)}, dentro del máximo del convenio y de la ley.`]],
    ['JORNADA', [`La jornada es ${c.jornada === 'completa' ? 'completa' : 'parcial'}, de ${c.horas || BLANCO} horas semanales${c.horario.trim() ? `, con esta distribución: ${c.horario.trim()}` : ''}. Se respetarán los descansos legales y se registrará la jornada diaria.`]],
    ['SALARIO', [`El Trabajador cobrará ${importe(c.salario)} ${PERIODO[c.periodo]}${c.periodo === 'servicio' ? '' : ` en ${c.pagas} pagas`}, con las deducciones de Seguridad Social e IRPF que correspondan, por transferencia a la cuenta ${v(c.iban)}. No será inferior al del convenio ni al salario mínimo.`]],
    ['VACACIONES', [`${c.vacaciones} días naturales por año trabajado, o la parte proporcional, en fechas acordadas entre las partes.`]],
    ['CONVENIO', [`En lo no previsto se aplican el Estatuto de los Trabajadores y el convenio colectivo de ${v(c.convenio)}.`]],
    ['PREVENCIÓN DE RIESGOS', ['La Montada dará la formación, la información y los equipos de protección necesarios para el puesto. El Trabajador los usará y seguirá las normas de seguridad en montajes, desmontajes y eventos.']],
  ];
  lista.push(['CONFIDENCIALIDAD Y MATERIAL', ['Los datos de clientes, precios y proyectos son confidenciales, también al terminar el contrato. El material de La Montada se cuida y se devuelve al terminar.']],
    ['PROTECCIÓN DE DATOS', ['La Montada trata los datos personales de este contrato para gestionarlo y cumplir sus obligaciones legales. Se pueden ejercer los derechos de acceso, rectificación, supresión y los demás previstos en la ley escribiendo a La Montada.']]);
  if (c.otros.trim()) lista.push(['OTROS ACUERDOS', [c.otros.trim()]]);
  return lista.map(([t, parrafos], i) => ({ titulo: `${i + 1}. ${t}`, parrafos }));
}
export function contratoTrabajadorPdf(c: ContratoTrabajador, emisor: EmisorContrato) {
  const k = nuevoDocContrato(), servicios = c.tipo === 'servicios', parte = servicios ? (c.sociedad ? 'La Empresa colaboradora' : 'El Profesional') : 'El Trabajador';
  k.text(servicios ? 'CONTRATO DE PRESTACIÓN DE SERVICIOS' : 'CONTRATO DE TRABAJO', { bold: true, size: 12.5, gap: 1.5 });
  k.text(`${servicios ? (c.sociedad ? 'Empresa colaboradora' : 'Profesional autónomo') : TIPOS_CONTRATO_T[c.tipo]} · ${v(c.nombre)}`, { size: 8.5, color: BROWN, gap: 5 });
  k.text(parteMontada(emisor, c.firmante));
  k.text(c.sociedad && servicios ? `De otra parte, ${v(c.nombre)}, con CIF ${v(c.dni)}, domicilio en ${v(c.domicilio)}, representada por ${v(c.representante ?? '')} («${parte}»).` : `De otra parte, ${v(c.nombre)}, con DNI/NIE ${v(c.dni)}, domicilio en ${v(c.domicilio)}${servicios ? '' : ` y número de la Seguridad Social ${v(c.numSS)}`} («${parte}»).`);
  k.text('Ambas partes se reconocen capacidad suficiente para contratar y acuerdan lo siguiente:', { gap: 4 });
  for (const cl of clausulasTrabajador(c)) { k.titulo(cl.titulo); cl.parrafos.forEach((p) => k.text(p)); }
  if (k.y > k.BOTTOM - 60) k.next(); else k.y += 6;
  k.text(`En prueba de conformidad, ambas partes firman este contrato por duplicado. Lugar: ${v(c.lugarFirma)}. Fecha de firma: ${fecha(c.fechaFirma)}.`, { gap: 0 });
  k.firmas(['La Montada Sound, S.L.', v(c.firmante)], [parte, v(c.sociedad && servicios ? c.representante ?? '' : c.nombre)], 24);
  k.pie();
  return k.d;
}
