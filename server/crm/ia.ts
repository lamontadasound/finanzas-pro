// Lectura de correos de clientes con Claude (salida estructurada). Solo se usa cuando el correo
// no tiene formato fijo (Bodas.net y la web se leen sin IA). Necesita ANTHROPIC_API_KEY en Vercel.
import Anthropic from '@anthropic-ai/sdk';
import { SERVICIOS_PEDIDOS } from '../../src/lib/crm';
import type { DatosLead } from '../../src/lib/crmEntrada';

export const hayIA = () => !!(process.env.ANTHROPIC_API_KEY ?? '').trim();
export interface LecturaIA { esCliente: boolean; motivoNoCliente: string; datos: Partial<DatosLead>; dudosos: string[] }
export type LeerConIA = (correo: { de: string; asunto: string; texto: string }, hoy: string) => Promise<LecturaIA>;

const ESQUEMA = {
  type: 'object', additionalProperties: false,
  required: ['es_cliente', 'motivo_no_cliente', 'nombre', 'telefono', 'email', 'fecha_evento', 'zona', 'invitados', 'tipo_evento', 'servicios', 'mensaje', 'dudosos'],
  properties: {
    es_cliente: { type: 'boolean', description: 'true solo si es una persona o empresa que quiere contratar algo para su evento o local (pide información, precio o disponibilidad), o responde sobre su evento' },
    motivo_no_cliente: { type: 'string', description: 'Si no es cliente: spam, newsletter, proveedor, factura, notificación automática… Vacío si es cliente' },
    nombre: { type: 'string', description: 'Nombre del cliente tal como lo escribe. Vacío si no aparece' },
    telefono: { type: 'string', description: 'Teléfono tal como aparece. Vacío si no hay' },
    email: { type: 'string', description: 'Email de contacto del cliente. Vacío si no hay' },
    fecha_evento: { type: 'string', description: 'Fecha del evento en AAAA-MM-DD. Si no dice el año, la próxima vez que llegue ese día. Vacío si no la dice' },
    zona: { type: 'string', description: 'Lugar, finca, localidad o provincia del evento. Vacío si no la dice' },
    invitados: { type: 'integer', description: 'Número de invitados; 0 si no lo dice' },
    tipo_evento: { type: 'string', enum: ['boda', 'corporativo', 'privado', 'alquiler', 'otro', ''] },
    servicios: { type: 'array', items: { type: 'string', enum: [...SERVICIOS_PEDIDOS] }, description: 'Solo lo que pide expresamente. DJ, sonido, luces, escenario, pantallas, alquiler o packs = Audiovisual' },
    mensaje: { type: 'string', description: 'Lo que pide el cliente, resumido en español en 1-3 frases' },
    dudosos: { type: 'array', items: { type: 'string', enum: ['nombre', 'telefono', 'email', 'fecha_evento', 'zona', 'invitados', 'tipo_evento', 'servicios'] }, description: 'Campos rellenados que no están claros' },
  },
} as const;

const SISTEMA = `Lees correos que llegan a La Montada Sound (sonido, DJ, luces, escenarios, casino y montajes para bodas y eventos en Madrid) y sacas los datos del posible cliente.
Reglas:
- No inventes nada. Lo que no esté escrito se deja vacío (o 0 en invitados) y, si lo has deducido sin seguridad, va en «dudosos».
- El correo puede estar en otro idioma o venir de un formulario: el mensaje resumido va en español.
- Ignora firmas, avisos legales y el texto citado de correos anteriores.
- Quien busca trabajo (técnicos, DJs, currículums), propone colaborar, vende algo o manda su música no es cliente, aunque hable de bodas o eventos.
- Proveedores, facturas, newsletters, publicidad, spam y avisos automáticos no son clientes.`;

/** Lector real (Claude Opus 5.5, esfuerzo bajo, con respaldo automático si el modelo declina). */
export function lectorClaude(): LeerConIA {
  const client = new Anthropic({ timeout: 40_000, maxRetries: 1 });
  return async (c, hoy) => {
    const r = await client.beta.messages.create({
      model: 'claude-opus-5-5', max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ESQUEMA as unknown as Record<string, unknown> } },
      system: SISTEMA,
      messages: [{ role: 'user', content: `Hoy es ${hoy}.\n\n<correo>\nDe: ${c.de}\nAsunto: ${c.asunto}\n\n${c.texto.slice(0, 12_000)}\n</correo>` }],
    });
    if (r.stop_reason === 'refusal') throw new Error('La IA no ha querido leer este correo.');
    if (r.stop_reason === 'max_tokens') throw new Error('La respuesta de la IA se ha cortado.');
    const t = r.content.find((b) => b.type === 'text');
    if (!t || t.type !== 'text') throw new Error('La IA no ha devuelto datos.');
    const j = JSON.parse(t.text) as Record<string, any>;
    return {
      esCliente: !!j.es_cliente, motivoNoCliente: String(j.motivo_no_cliente ?? ''), dudosos: Array.isArray(j.dudosos) ? j.dudosos : [],
      datos: { nombre: j.nombre ?? '', telefono: j.telefono ?? '', email: j.email ?? '', fechaEvento: j.fecha_evento ?? '', zona: j.zona ?? '', invitados: j.invitados || null, tipoEvento: j.tipo_evento || '', servicios: j.servicios ?? [], mensaje: j.mensaje ?? '' },
    };
  };
}
/** Texto del error para «Error – reprocesar» (sin datos del correo). */
export function errorIA(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'La clave de la IA no es válida (ANTHROPIC_API_KEY).';
  if (e instanceof Anthropic.RateLimitError) return 'La IA está saturada en este momento.';
  if (e instanceof Anthropic.APIConnectionError) return 'No se ha podido conectar con la IA.';
  if (e instanceof Anthropic.APIError) return `La IA ha fallado (${e.status ?? 'sin código'}).`;
  return (e as Error)?.message || 'La IA ha fallado.';
}
