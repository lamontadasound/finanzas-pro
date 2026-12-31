import { useState } from 'react';
import { Copy, Mail, MessageCircle, Send } from 'lucide-react';
import { Chips, FormGroup } from '../kit';
import { llamarCRM } from '../../lib/crmApi';
import type { Lead } from '../../lib/soundLeads';
import { lineaDeIngreso } from '../../lib/contabilidad';
import { useStore } from '../../store/useStore';
import { CASOS, casoDe, enlaceCorreo, enlaceWhatsApp, fechaLibre, respuestaPreparada, telWhatsApp, type Caso } from '../../lib/crmRespuestas';

/** Mensaje listo para mandar al lead. Abre WhatsApp o el correo con el texto escrito: lo envía la persona. */
export function RespuestaPreparada({ lead }: { lead: Lead }) {
  const [caso, setCaso] = useState<Caso | null>(null), [editado, setEditado] = useState<string | null>(null), [copiado, setCopiado] = useState(false);
  const [enviando, setEnviando] = useState(false), [hecho, setHecho] = useState<{ ok: boolean; texto: string } | null>(null);
  const enviar = async () => { setEnviando(true); try { setHecho(await llamarCRM<{ ok: boolean; texto: string }>('enviar_primera', { lead: lead.id, texto })); } catch (e) { setHecho({ ok: false, texto: (e as Error).message }); } finally { setEnviando(false); } };
  // El enlace abre el chat; a la vez se apunta en el CRM (y se anula el correo si estaba esperando su hora).
  const porWhatsApp = () => { if (lead.primer_contacto || hecho?.ok) return; void llamarCRM<{ ok: boolean; texto: string }>('enviar_primera', { lead: lead.id, texto, por: 'whatsapp' }).then(setHecho, (e: Error) => setHecho({ ok: false, texto: e.message })); };
  const ingresos = useStore((s) => s.ingresos), eventos = ingresos.filter((i) => lineaDeIngreso(i) === 'montada_sound').map((i) => ({ fecha: i.fechaEvento ?? '', fin: i.fechaFin, estado: i.estadoPago }));
  // Quien no puede ver los eventos no los tiene cargados: entonces no se afirma que el día esté libre.
  const libre = fechaLibre(lead.fecha_evento, eventos.length ? eventos : null, new Date().toLocaleDateString('en-CA'));
  const c = caso ?? casoDe(lead), texto = editado ?? respuestaPreparada(lead, c, libre);
  return <FormGroup title="Respuesta preparada">
    <div className="field field-wide"><Chips label="Tipo de respuesta" value={c} onChange={(v) => { setCaso(v); setEditado(null); }} options={(Object.keys(CASOS) as Caso[]).map((v) => ({ value: v, label: CASOS[v] }))} /></div>
    <div className="field field-wide"><textarea aria-label="Texto de la respuesta" className="input-form" rows={9} value={texto} onChange={(e) => { setEditado(e.target.value); setCopiado(false); }} />
      <span className="field-hint">No se envía sola. «Enviar por correo» la manda desde info@; «WhatsApp» abre el chat con el texto escrito. El primer mensaje queda apuntado en el CRM.</span>
      {libre === false && <span className="field-hint text-[#a15c00]">Ese día ya hay un evento: mira si podéis antes de contestar.</span>}</div>
    {hecho && <p role="status" className={`field field-wide text-[14px] ${hecho.ok ? '' : 'text-red-700'}`}>{hecho.texto}</p>}
    <div className="field field-wide flex flex-wrap gap-2">
      {lead.email && !lead.primer_contacto && !hecho?.ok && <button type="button" className="btn btn-primary" disabled={enviando} onClick={() => void enviar()}><Send size={15} />{enviando ? 'Enviando…' : 'Enviar por correo'}</button>}
      {telWhatsApp(lead.telefono) && <a className="btn btn-secondary" target="_blank" rel="noreferrer" href={enlaceWhatsApp(lead.telefono, texto)} onClick={porWhatsApp}><MessageCircle size={15} />WhatsApp</a>}
      {lead.email && !!lead.primer_contacto && <a className="btn btn-secondary" href={enlaceCorreo(lead.email, texto)}><Mail size={15} />Correo</a>}
      <button type="button" className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText(texto).then(() => setCopiado(true), () => undefined)}><Copy size={15} />{copiado ? 'Copiado' : 'Copiar'}</button>
    </div>
  </FormGroup>;
}
