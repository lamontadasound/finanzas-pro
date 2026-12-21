// Pruebas obligatorias de la entrada de leads por correo (punto C.10). Todo con datos inventados.
import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { autorizadoBasic, firmaMailgun, firmarAccion, leerAccion, leerAviso, procesar, type Aviso, type Config, type FilaCorreo, type Repo } from './entrada';
import type { LeerConIA, LecturaIA } from './ia';
import type { CorreoEntrante } from '../../src/lib/crmEntrada';
import { claveTelefono, extraerFecha, htmlATexto, normalizarTelefono } from '../../src/lib/crmEntrada';
import type { Lead } from '../../src/lib/soundLeads';

// ── Base de datos en memoria ─────────────────────────────────────────────────
function memoria(cfg: Partial<Config> = {}) {
  const correos: FilaCorreo[] = [], leads: Lead[] = [], actividades: { lead_id: string; tipo: string; texto: string }[] = [], avisos: Aviso[] = [], auditoria: string[] = [];
  let turno = 0, num = 100;
  const config: Config = { automatico: true, modo_revision: false, responsables: ['Edu', 'Lola', 'Julia', 'Rodrigo', 'Marco'], ignorar: ['grupoprisma', 'asunto:factura'], ...cfg };
  const repo: Repo = {
    config: async () => config,
    guardarCorreo: async (c) => {
      const f = correos.find((x) => x.message_id === c.message_id); if (f) return { fila: f, nuevo: false };
      const fila: FilaCorreo = { ...c, id: `c${correos.length + 1}`, canal: null, resultado: 'pendiente', motivo: '', lead_id: null, datos: null, intentos: 0 }; correos.push(fila); return { fila, nuevo: true };
    },
    actualizarCorreo: async (id, cambio) => { Object.assign(correos.find((x) => x.id === id)!, cambio); },
    leadsDelContacto: async (email, tel) => leads.filter((l) => (email && l.email === email) || (tel && claveTelefono(l.telefono) === tel)),
    crearLead: async (l) => { const n = { id: `l${++num}`, numero: num, ...l } as Lead; leads.push(n); return n; },
    actualizarLead: async (id, cambio) => { Object.assign(leads.find((x) => x.id === id)!, cambio); },
    actividad: async (a) => { actividades.push(a); },
    turno: async () => (config.responsables.length ? config.responsables[turno++ % config.responsables.length] : null),
    auditar: async (h) => { auditoria.push(h); },
    avisar: async (a) => { avisos.push(a); },
  };
  return { repo, correos, leads, actividades, avisos, auditoria, config };
}
let n = 0;
const correo = (c: Partial<CorreoEntrante>): CorreoEntrante => ({ messageId: `m${++n}@test`, de: 'cliente@example.com', deNombre: '', para: 'leads@entrada.test', asunto: '', texto: '', html: '', cabeceras: {}, adjuntos: [], recibido: '2026-12-21T10:30:00Z', ...c });
/** IA de mentira: devuelve lo que se le pase, o falla. */
const iaFija = (r: Partial<LecturaIA> & { datos?: LecturaIA['datos'] }): LeerConIA => async () => ({ esCliente: true, motivoNoCliente: '', dudosos: [], datos: {}, ...r });
const iaCaida: LeerConIA = async () => { throw new Error('503 Service Unavailable'); };

const BODASNET = `Hola La Montada Sound,

Tienes una nueva solicitud de información.

Nombre: Lucía Martín Pardo
Email: lucia.prueba@example.com
Teléfono: 612 34 56 78
Fecha del evento: 14/06/2027
Número de invitados: 180
Lugar de celebración: Finca El Olivar, Toledo
Mensaje: Hola, buscamos DJ y sonorización para la ceremonia y la fiesta. ¿Tenéis disponibilidad?

Responder a esta solicitud desde Bodas.net`;

describe('Entrada de leads por correo · pruebas obligatorias', () => {
  it('1. Solicitud de Bodas.net completa → lead con todos los campos y canal Bodas.net', async () => {
    const m = memoria();
    const s = await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', deNombre: 'Bodas.net', asunto: 'Nueva solicitud de Lucía Martín Pardo', texto: BODASNET }), iaCaida);
    expect(s.resultado).toBe('lead_creado');
    const l = m.leads[0];
    expect(l).toMatchObject({ canal: 'Bodas.net', nombre: 'Lucía Martín Pardo', email: 'lucia.prueba@example.com', telefono: '+34612345678', fecha_evento: '2027-06-14', invitados: 180, zona: 'Finca El Olivar, Toledo', servicio: 'boda', contacto: 'Edu', origen: 'correo', fecha: '2026-12-21', hora_entrada: '11:30' });
    expect(l.servicios_ofrecidos).toEqual(['DJ', 'Sonorización']);
    expect(l.revisar).toEqual([]);
    expect(m.correos[0]).toMatchObject({ resultado: 'lead_creado', canal: 'Bodas.net', lead_id: l.id });
  });
  it('2. Bodas.net sin teléfono o sin fecha → lead con «Revisar»', async () => {
    const m = memoria();
    await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET.replace(/Teléfono:.*\n/, '') }), null);
    await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET.replace(/Fecha del evento:.*\n/, '').replace('lucia.prueba', 'otra.prueba').replace('612 34 56 78', '622 11 22 33') }), null);
    expect(m.leads).toHaveLength(2);
    expect(m.leads[0].revisar).toContain('telefono');
    expect(m.leads[0].telefono).toBe('');
    expect(m.leads[1].revisar).toContain('fecha_evento');
    expect(m.leads[1].fecha_evento).toBeNull();
  });
  it('3. Formulario de la web → canal Web (sin IA)', async () => {
    const m = memoria();
    const s = await procesar(m.repo, correo({ de: 'info@lamontada.es', deNombre: 'La Montada', asunto: 'Nueva solicitud · Boda · Carlos Ruiz Gómez', cabeceras: { 'reply-to': 'carlos.prueba@example.com' },
      texto: 'Nombre:       Carlos Ruiz Gómez\nEmail:        carlos.prueba@example.com\nTeléfono:     +34 699 000 111\nComunidad:    Madrid\nTipo:         Boda\nFecha:        2027-09-18\n\nMensaje:\nQueremos DJ y escenario para 220 invitados.\n\nOrigen:       Google · /bodas' }), iaCaida);
    expect(s.resultado).toBe('lead_creado');
    expect(m.leads[0]).toMatchObject({ canal: 'Web', nombre: 'Carlos Ruiz Gómez', telefono: '+34699000111', email: 'carlos.prueba@example.com', fecha_evento: '2027-09-18', invitados: 220, servicio: 'boda', zona: 'Madrid' });
    expect(m.leads[0].servicios_ofrecidos).toEqual(['DJ', 'Escenario']);
  });
  it('4. Notificación de Instagram con datos → canal Instagram', async () => {
    const m = memoria();
    const ia = iaFija({ datos: { nombre: 'Marta Gil', telefono: '655 44 33 22', mensaje: 'Pide precio de DJ para un cumpleaños', tipoEvento: 'privado', servicios: ['DJ'], fechaEvento: '2027-03-06' } });
    const s = await procesar(m.repo, correo({ de: 'no-reply@mail.instagram.com', asunto: 'marta.gil.prueba te ha enviado un mensaje', texto: 'Marta Gil: Hola! cuánto costaría un DJ para un cumple el 6 de marzo? mi tlf 655443322' }), ia);
    expect(s.resultado).toBe('lead_creado');
    expect(m.leads[0]).toMatchObject({ canal: 'Instagram', nombre: 'Marta Gil', telefono: '+34655443322', fecha_evento: '2027-03-06', servicio: 'privado' });
  });
  it('4b. Lead de un anuncio de Meta → canal Meta (anuncios)', async () => {
    const m = memoria();
    const ia = iaFija({ datos: { nombre: 'Jorge Prieto', telefono: '+34 677 888 999', email: 'jorge.prueba@example.com', servicios: ['Alquiler'], tipoEvento: 'alquiler' } });
    const s = await procesar(m.repo, correo({ de: 'notification@facebookmail.com', asunto: 'Tienes un nuevo cliente potencial de Alquiler de sonido', texto: 'Nombre completo: Jorge Prieto\nCorreo electrónico: jorge.prueba@example.com\nNúmero de teléfono: +34677888999' }), ia);
    expect(s.resultado).toBe('lead_creado');
    expect(m.leads[0]).toMatchObject({ canal: 'Meta (anuncios)', nombre: 'Jorge Prieto', telefono: '+34677888999', email: 'jorge.prueba@example.com' });
  });
  it('5. Correo directo «quería precio para una boda el 12 de junio en Toledo, 150 invitados» → canal Email con fecha, zona e invitados', async () => {
    const m = memoria();
    // La IA de mentira solo devuelve la zona: fecha, invitados y tipo salen de las reglas.
    const s = await procesar(m.repo, correo({ de: 'paula.prueba@example.com', deNombre: 'Paula Serrano', asunto: 'Presupuesto boda', texto: 'Hola, quería precio para una boda el 12 de junio en Toledo, 150 invitados. Gracias!\n\n--\nEnviado desde mi iPhone' }), iaFija({ datos: { zona: 'Toledo' } }));
    expect(s.resultado).toBe('lead_creado');
    expect(m.leads[0]).toMatchObject({ canal: 'Email', nombre: 'Paula Serrano', email: 'paula.prueba@example.com', fecha_evento: '2027-06-12', zona: 'Toledo', invitados: 150, servicio: 'boda' });
    expect(m.leads[0].revisar).toEqual(expect.arrayContaining(['telefono', 'servicios']));
  });
  it('6. El mismo cliente escribe otra vez → se añade al lead existente, sin duplicar, y avisa al responsable', async () => {
    const m = memoria();
    await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET }), null);
    const s = await procesar(m.repo, correo({ de: 'lucia.prueba@example.com', deNombre: 'Lucía', asunto: 'Re: presupuesto', texto: 'Perfecto, ¿podemos vernos el jueves?' }), iaFija({ datos: { email: 'lucia.prueba@example.com' } }));
    expect(s.resultado).toBe('actividad');
    expect(m.leads).toHaveLength(1);
    expect(m.actividades.filter((a) => a.lead_id === m.leads[0].id).map((a) => a.texto)).toContainEqual(expect.stringContaining('El cliente ha respondido'));
    expect(m.avisos[0]).toMatchObject({ personas: ['Edu'], titulo: 'Lucía Martín Pardo ha vuelto a escribir' });
  });
  it('6b. También lo reconoce por el teléfono escrito de otra forma', async () => {
    const m = memoria();
    await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET }), null);
    const s = await procesar(m.repo, correo({ de: 'otro.correo@example.com', asunto: 'Hola', texto: 'Soy Lucía, mi móvil es 0034 612-345-678' }), iaFija({ datos: { telefono: '0034 612-345-678' } }));
    expect(s.resultado).toBe('actividad');
    expect(m.leads).toHaveLength(1);
  });
  it('7. El mismo correo llega dos veces (mismo Message-ID) → se procesa una vez', async () => {
    const m = memoria();
    const c = correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET, messageId: 'repetido-123@bodas.net' });
    await procesar(m.repo, c, null);
    const s = await procesar(m.repo, { ...c }, null);
    expect(s.resultado).toBe('duplicado');
    expect(m.leads).toHaveLength(1);
    expect(m.correos).toHaveLength(1);
    expect(m.actividades).toHaveLength(2); // «creado» y «asignado», una sola vez
  });
  it('8. Cliente de un lead «Cerrado» (o «Perdido») vuelve a escribir → se reabre', async () => {
    const m = memoria();
    m.leads.push({ id: 'viejo', numero: 7, nombre: 'Andrés Prueba', email: 'andres.prueba@example.com', telefono: '+34600111222', contacto: 'Lola', nif: '', direccion: '', canal: 'Email', servicio: 'boda', estado: 'cerrado', motivo: '', notas: '', fecha: '2026-09-01', cierre: '2026-11-01' } as Lead);
    m.leads.push({ id: 'perdido', numero: 8, nombre: 'Bea Prueba', email: 'bea.prueba@example.com', telefono: '', contacto: 'Marco', nif: '', direccion: '', canal: 'Email', servicio: 'boda', estado: 'no_convertido', motivo_perdida: 'precio', motivo: '', notas: '', fecha: '2026-09-01', cierre: '2026-10-01' } as Lead);
    const s = await procesar(m.repo, correo({ de: 'andres.prueba@example.com', asunto: 'Seguimos buscando', texto: 'Al final retomamos la idea, ¿seguís libres?' }), iaFija({}));
    const s2 = await procesar(m.repo, correo({ de: 'bea.prueba@example.com', asunto: 'Hola otra vez', texto: 'Nos lo hemos pensado' }), iaFija({}));
    expect(s.resultado).toBe('actividad'); expect(s2.resultado).toBe('actividad');
    expect(m.leads).toHaveLength(2);
    expect(m.leads[0]).toMatchObject({ estado: 'pendiente', cierre: null });
    expect(m.leads[1]).toMatchObject({ estado: 'pendiente', motivo_perdida: null });
    expect(s.motivo).toMatch(/reabierto/);
  });
  it('9. Newsletter, spam, factura de proveedor y notificación automática → ignorados con su motivo', async () => {
    const m = memoria();
    const casos = [
      correo({ de: 'news@tiendadesonido.example', asunto: 'Ofertas de diciembre', texto: 'Darse de baja', cabeceras: { 'List-Unsubscribe': '<mailto:baja@x>' } }),
      correo({ de: 'premio@ganador.example', asunto: '***SPAM*** Has ganado', texto: 'Haz clic', cabeceras: { 'X-Spam-Flag': 'YES' } }),
      correo({ de: 'facturacion@grupoprisma.example', asunto: 'Factura 2026-0451', texto: 'Adjuntamos factura' }),
      correo({ de: 'no-reply@banco.example', asunto: 'Se ha realizado un cargo', texto: 'Movimiento en su cuenta' }),
      correo({ de: 'alguien@example.com', asunto: 'Respuesta automática: fuera de la oficina', texto: 'Vuelvo el lunes', cabeceras: { 'Auto-Submitted': 'auto-replied' } }),
    ];
    const r = [];
    for (const c of casos) r.push(await procesar(m.repo, c, iaFija({ esCliente: false, motivoNoCliente: 'no debería llegar a la IA' })));
    expect(r.map((x) => x.resultado)).toEqual(['ignorado', 'ignorado', 'ignorado', 'ignorado', 'ignorado']);
    expect(r.map((x) => x.motivo)).toEqual(['Newsletter o envío masivo', 'Spam', 'Lista de ignorados (remitente «grupoprisma»)', 'Notificación automática', 'Notificación automática']);
    expect(m.leads).toHaveLength(0);
  });
  it('9b. Lo que la IA dice que no es un cliente también se ignora con su motivo', async () => {
    const m = memoria();
    const s = await procesar(m.repo, correo({ de: 'comercial@proveedor.example', asunto: 'Nuevo catálogo de focos', texto: 'Le presentamos nuestro catálogo' }), iaFija({ esCliente: false, motivoNoCliente: 'Proveedor ofreciendo productos' }));
    expect(s).toMatchObject({ resultado: 'ignorado', motivo: 'No es un cliente: Proveedor ofreciendo productos' });
  });
  it('10. Correo con adjunto, HTML raro o en inglés → se procesa sin errores', async () => {
    const m = memoria();
    const html = '<html><head><style>p{color:red}</style><script>alert(1)</script></head><body><table><tr><td><p>Hola&nbsp;equipo,<br>nos&nbsp;casamos el <b>3&nbsp;de&nbsp;octubre&nbsp;de&nbsp;2027</b> en Segovia &amp; somos 90&nbsp;personas.</p></td></tr></table><div>Tel: 6&#49;0 22 33 44</div></body></html>';
    const a = await procesar(m.repo, correo({ de: 'raro@example.com', deNombre: 'Irene', asunto: 'Boda', html, adjuntos: [{ nombre: 'plano.pdf', tipo: 'application/pdf', tam: 240_000 }] }), iaFija({}));
    const b = await procesar(m.repo, correo({ de: 'john.test@example.co.uk', deNombre: 'John Smith', asunto: 'Wedding DJ in Madrid', texto: 'Hi! We are getting married on June 21st 2027 near Madrid, about 120 guests. Could you send prices for a DJ and sound system?' }), iaFija({ datos: { mensaje: 'Boda en junio de 2027 cerca de Madrid; pide precio de DJ y sonido.' } }));
    expect(a.resultado).toBe('lead_creado'); expect(b.resultado).toBe('lead_creado');
    expect(m.leads[0]).toMatchObject({ fecha_evento: '2027-10-03', invitados: 90, telefono: '+34610223344', servicio: 'boda' });
    expect(m.correos[0].adjuntos).toEqual([{ nombre: 'plano.pdf', tipo: 'application/pdf', tam: 240_000 }]);
    expect(m.correos[0].texto).not.toMatch(/alert|color:red|</);
    expect(m.leads[1]).toMatchObject({ fecha_evento: '2027-06-21', invitados: 120, servicio: 'boda', nombre: 'John Smith', notas: 'Boda en junio de 2027 cerca de Madrid; pide precio de DJ y sonido.' });
    expect(m.leads[1].servicios_ofrecidos).toEqual(['DJ', 'Sonorización']);
  });
  it('11. Caída del servicio de IA → el correo queda como «Error – reprocesar» y no se pierde; al reprocesar se crea el lead', async () => {
    const m = memoria();
    const c = correo({ de: 'sara.prueba@example.com', deNombre: 'Sara', asunto: 'Info', texto: 'Hola, quería info para una comunión el 9 de mayo, 60 personas' });
    const s = await procesar(m.repo, c, iaCaida);
    expect(s.resultado).toBe('error');
    expect(m.correos[0]).toMatchObject({ resultado: 'error', texto: expect.stringContaining('comunión') });
    expect(m.correos[0].motivo).toMatch(/^Error – reprocesar/);
    expect(m.leads).toHaveLength(0);
    const sinClave = await procesar(m.repo, correo({ de: 'x@example.com', asunto: 'Hola', texto: 'precio dj' }), null);
    expect(sinClave.motivo).toMatch(/ANTHROPIC_API_KEY/);
    // Reprocesar (mismo Message-ID) cuando la IA vuelve.
    const r = await procesar(m.repo, c, iaFija({}), { reprocesar: true });
    expect(r.resultado).toBe('lead_creado');
    expect(m.leads[0]).toMatchObject({ fecha_evento: '2027-05-09', invitados: 60, servicio: 'privado' });
    expect(m.correos.find((x) => x.id === s.correoId)).toMatchObject({ resultado: 'lead_creado', intentos: 2 });
  });
  it('Asignación por turnos entre los responsables activos', async () => {
    const m = memoria({ responsables: ['Lola', 'Marco'] });
    for (const i of [1, 2, 3]) await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET.replace('lucia.prueba', `p${i}`).replace('612 34 56 78', `61200000${i}`) }), null);
    expect(m.leads.map((l) => l.contacto)).toEqual(['Lola', 'Marco', 'Lola']);
  });
  it('Modo revisión: el lead queda «Pendiente de revisar» y no avisa a nadie', async () => {
    const m = memoria({ modo_revision: true });
    await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET }), null);
    await procesar(m.repo, correo({ de: 'lucia.prueba@example.com', asunto: 'Re', texto: '¿Hay novedades?' }), iaFija({}));
    expect(m.leads[0].en_revision).toBe(true);
    expect(m.avisos).toHaveLength(0);
  });
  it('Con la automatización apagada no se avisa a nadie (pero el correo se guarda)', async () => {
    const m = memoria({ automatico: false });
    await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET }), null);
    await procesar(m.repo, correo({ de: 'lucia.prueba@example.com', asunto: 'Re', texto: 'Hola' }), iaFija({}));
    expect(m.avisos).toHaveLength(0);
  });
});

describe('Lo que manda el servicio de entrada y la seguridad', () => {
  const ahora = '2026-12-21T10:00:00.000Z';
  it('CloudMailin (JSON normalizado)', () => {
    const c = leerAviso({ envelope: { from: 'ana@example.com', to: 'abc@cloudmailin.net' }, headers: { from: 'Ana Pérez <ana@example.com>', subject: 'Boda', message_id: '<id-1@example.com>', date: 'Mon, 21 Dec 2026 09:58:00 +0000' }, plain: 'Hola', html: '<p>Hola</p>', attachments: [{ file_name: 'a.pdf', content_type: 'application/pdf', size: 12 }] }, ahora);
    expect(c).toMatchObject({ messageId: 'id-1@example.com', de: 'ana@example.com', deNombre: 'Ana Pérez', asunto: 'Boda', texto: 'Hola', adjuntos: [{ nombre: 'a.pdf', tipo: 'application/pdf', tam: 12 }], recibido: '2026-12-21T09:58:00.000Z' });
  });
  it('Postmark y Mailgun', () => {
    expect(leerAviso({ FromFull: { Email: 'B@Example.com', Name: 'Bea' }, Subject: 'Hola', TextBody: 't', MessageID: 'pm-1', Headers: [{ Name: 'Message-ID', Value: '<orig@x>' }] }, ahora)).toMatchObject({ de: 'b@example.com', deNombre: 'Bea', messageId: 'orig@x' });
    expect(leerAviso({ sender: 'c@example.com', from: 'Carla <c@example.com>', subject: 'S', 'body-plain': 'x', 'Message-Id': '<mg@x>', 'message-headers': '[["List-Id","x"]]' }, ahora)).toMatchObject({ de: 'c@example.com', messageId: 'mg@x', cabeceras: { 'list-id': 'x' } });
  });
  it('Sin Message-ID: huella estable del contenido (reenviarlo no duplica)', () => {
    const b = { envelope: { from: 'a@example.com' }, headers: { subject: 'x' }, plain: 'y' };
    expect(leerAviso(b, ahora).messageId).toBe(leerAviso(b, ahora).messageId);
    expect(() => leerAviso({ foo: 1 }, ahora)).toThrow();
  });
  it('Contraseña del servicio de entrada (Basic) y firma de Mailgun', () => {
    const basic = (u: string, p: string) => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;
    expect(autorizadoBasic(basic('crm', 'secreto-largo'), 'secreto-largo')).toBe(true);
    expect(autorizadoBasic(basic('crm', 'otro'), 'secreto-largo')).toBe(false);
    expect(autorizadoBasic('', 'secreto-largo')).toBe(false);
    expect(autorizadoBasic(basic('crm', ''), '')).toBe(false);
    const ts = '1798106400', token = 'tok', clave = 'clave-firma';
    const signature = createHmac('sha256', clave).update(ts + token).digest('hex');
    expect(firmaMailgun({ timestamp: ts, token, signature }, clave, 1798106400_000)).toBe(true);
    expect(firmaMailgun({ timestamp: ts, token, signature }, clave, 1798106400_000 + 3_600_000)).toBe(false); // caducada
    expect(firmaMailgun({ timestamp: ts, token, signature: 'mal' }, clave, 1798106400_000)).toBe(false);
  });
  it('Botones de los avisos: firmados y con caducidad', () => {
    const t = firmarAccion('s', 'lead-1', 'contactado', 2_000);
    expect(leerAccion('s', t, 1_000)).toEqual({ l: 'lead-1', a: 'contactado' });
    expect(leerAccion('s', t, 3_000)).toBeNull();
    expect(leerAccion('otro', t, 1_000)).toBeNull();
    expect(leerAccion('s', t.replace(/^./, 'x'), 1_000)).toBeNull();
  });
});

describe('Lectura de datos', () => {
  it('Teléfonos a +34', () => {
    expect(['612345678', '612 34 56 78', '+34 612-345-678', '0034612345678', '34612345678', '91 123 45 67', '+44 7700 900123', '12345', ''].map(normalizarTelefono))
      .toEqual(['+34612345678', '+34612345678', '+34612345678', '+34612345678', '+34612345678', '+34911234567', '+447700900123', '', '']);
  });
  it('Fechas en varios formatos (sin año: la próxima)', () => {
    expect(extraerFecha('el 12 de junio', '2026-12-21')).toBe('2027-06-12');
    expect(extraerFecha('el 28 de diciembre', '2026-12-21')).toBe('2026-12-28');
    expect(extraerFecha('14/06/2027', '2026-12-21')).toBe('2027-06-14');
    expect(extraerFecha('31/02/2027', '2026-12-21')).toBe('');
    expect(extraerFecha('June 21st, 2027', '2026-12-21')).toBe('2027-06-21');
    expect(extraerFecha('sin fecha', '2026-12-21')).toBe('');
  });
  it('HTML a texto', () => { expect(htmlATexto('<p>A&nbsp;&amp;&nbsp;B</p><br><b>C</b>')).toMatch(/^A & B\n+C$/); });
});
