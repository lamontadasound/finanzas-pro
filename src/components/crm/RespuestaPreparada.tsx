import { useState } from 'react';
import { Copy, Mail, MessageCircle } from 'lucide-react';
import { Chips, FormGroup } from '../kit';
import type { Lead } from '../../lib/soundLeads';
import { CASOS, casoDe, enlaceCorreo, enlaceWhatsApp, respuestaPreparada, telWhatsApp, type Caso } from '../../lib/crmRespuestas';

/** Mensaje listo para mandar al lead. Abre WhatsApp o el correo con el texto escrito: lo envía la persona. */
export function RespuestaPreparada({ lead }: { lead: Lead }) {
  const [caso, setCaso] = useState<Caso | null>(null), [editado, setEditado] = useState<string | null>(null), [copiado, setCopiado] = useState(false);
  const c = caso ?? casoDe(lead), texto = editado ?? respuestaPreparada(lead, c);
  return <FormGroup title="Respuesta preparada">
    <div className="field field-wide"><Chips label="Tipo de respuesta" value={c} onChange={(v) => { setCaso(v); setEditado(null); }} options={(Object.keys(CASOS) as Caso[]).map((v) => ({ value: v, label: CASOS[v] }))} /></div>
    <div className="field field-wide"><textarea aria-label="Texto de la respuesta" className="input-form" rows={9} value={texto} onChange={(e) => { setEditado(e.target.value); setCopiado(false); }} />
      <span className="field-hint">No se envía sola: se abre WhatsApp o el correo con el texto y tú le das a enviar. Después marca «Contactado hoy».</span></div>
    <div className="field field-wide flex flex-wrap gap-2">
      {telWhatsApp(lead.telefono) && <a className="btn btn-primary" target="_blank" rel="noreferrer" href={enlaceWhatsApp(lead.telefono, texto)}><MessageCircle size={15} />WhatsApp</a>}
      {lead.email && <a className="btn btn-secondary" href={enlaceCorreo(lead.email, texto)}><Mail size={15} />Correo</a>}
      <button type="button" className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText(texto).then(() => setCopiado(true), () => undefined)}><Copy size={15} />{copiado ? 'Copiado' : 'Copiar'}</button>
    </div>
  </FormGroup>;
}
