// Pruebas obligatorias de la entrada de leads por correo (punto C.10). Todo con datos inventados.
import { describe, expect, it } from 'vitest';
import { firmarAccion, leerAccion, procesar, type Aviso, type Config, type FilaCorreo, type Repo } from './entrada';
import type { LeerConIA, LecturaIA } from './ia';
import type { CorreoEntrante } from '../../src/lib/crmEntrada';
import { carpetaClientes, leerBruto, leerNuevos, type Buzon, type Marca, FALLO_CLAVE } from './carpeta';
import { enHorario, enviarPrimera, diaLibre, enviarProgramados, primeraWhatsApp, horaDeSalida, mensajeOK, mensajeSieteDias, tocaLeer } from './automatico';
import { claveTelefono, extraerFecha, htmlATexto, normalizarTelefono, soloDelCliente } from '../../src/lib/crmEntrada';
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
    expect(l.servicios_ofrecidos).toEqual(['Audiovisual']);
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
    expect(m.leads[0].servicios_ofrecidos).toEqual(['Audiovisual']);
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
    expect(m.leads[0].revisar).toEqual(expect.arrayContaining(['telefono']));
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
    expect(m.leads[1].servicios_ofrecidos).toEqual(['Audiovisual']);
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

describe('Seguridad', () => {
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

describe('Carpeta «Ventas»', () => {
  const c = { carpeta: true };
  /** Buzón de mentira: número de correo → correo. */
  const buzon = (xs: Record<number, CorreoEntrante>, validez = 'v1'): Buzon => {
    const uids = Object.keys(xs).map(Number);
    return { validez, siguiente: Math.max(0, ...uids) + 1, total: uids.length, leer: async (u) => xs[u] ?? null, desdeFecha: async () => uids,
      desdeUid: async (u) => { const r = uids.filter((x) => x >= u); return r.length ? r : uids.slice(-1); } }; // como IMAP: «n:*» siempre trae el último
  };
  const pasar = async (m: ReturnType<typeof memoria>, b: Buzon, marca: Marca | null, tiempo?: () => boolean) => {
    const guardadas: Marca[] = [];
    const r = await leerNuevos(b, marca, new Date('2026-12-20T00:00:00Z'), async (x) => (await procesar(m.repo, x, null, { reprocesar: true, ...c })).resultado, async (x) => { guardadas.push(x); }, tiempo);
    return { ...r, guardadas };
  };
  it('La primera vez no importa lo que ya había; después, solo lo que se mueve a la carpeta', async () => {
    const m = memoria(), viejo = correo({ de: 'viejo@example.com', asunto: 'Antiguo', texto: 'Hola' });
    const a = await pasar(m, buzon({ 5: viejo }), null);
    expect(a).toMatchObject({ primera: true, marca: { uid: 5, validez: 'v1' }, resultados: [] });
    // Sin nada nuevo, el servidor devuelve el último: no se vuelve a leer.
    expect((await pasar(m, buzon({ 5: viejo }), a.marca)).resultados).toEqual([]);
    const b = await pasar(m, buzon({ 5: viejo, 8: correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET, recibido: '2026-12-19T09:00:00Z' }) }), a.marca);
    expect(b).toMatchObject({ resultados: ['lead_creado'], marca: { uid: 8 } });
    expect(m.leads[0]).toMatchObject({ canal: 'Bodas.net', nombre: 'Lucía Martín Pardo', aviso_contacto: 1 });
  });
  it('Si se acaba el tiempo, sigue por donde iba y no duplica', async () => {
    const m = memoria(), b = buzon({ 1: correo({ de: 'uno@example.com', texto: 'DJ' }), 2: correo({ de: 'dos@example.com', texto: 'DJ' }) }); let k = 0;
    const r = await pasar(m, b, { validez: 'v1', uid: 0 }, () => k++ < 1);
    expect(r).toMatchObject({ terminado: false, marca: { uid: 1 } });
    expect(await pasar(m, b, r.marca)).toMatchObject({ terminado: true, marca: { uid: 2 } });
    expect(m.leads.map((l) => l.email)).toEqual(['uno@example.com', 'dos@example.com']);
  });
  it('Si el servidor renumera la carpeta, repasa por fecha sin duplicar leads', async () => {
    const m = memoria(), x = correo({ de: 'uno@example.com', texto: 'DJ' });
    const r = await pasar(m, buzon({ 40: x }), { validez: 'v1', uid: 39 });
    const s = await pasar(m, buzon({ 1: x, 2: correo({ de: 'dos@example.com', texto: 'DJ' }) }, 'v2'), r.marca);
    expect(s).toMatchObject({ resultados: ['duplicado', 'lead_creado'], marca: { validez: 'v2', uid: 2 } });
    expect(m.leads).toHaveLength(2);
  });
  it('Correo normal sin IA (o con la IA caída) → lead igualmente, con lo leído en «Revisar»', async () => {
    for (const ia of [null, iaCaida]) {
      const m = memoria();
      const s = await procesar(m.repo, correo({ de: 'paula.prueba@example.com', deNombre: 'Paula Serrano', asunto: 'Presupuesto', texto: 'Quería precio de DJ para una boda el 12 de junio, 150 invitados' }), ia, c);
      expect(s.resultado).toBe('lead_creado');
      expect(m.leads[0]).toMatchObject({ canal: 'Email', nombre: 'Paula Serrano', fecha_evento: '2027-06-12', invitados: 150 });
      expect(m.leads[0].revisar).toEqual(expect.arrayContaining(['nombre', 'telefono', 'fecha_evento', 'servicios', 'zona']));
    }
  });
  it('Lo que está en Ventas es un cliente aunque la IA dude; lo nuestro no', async () => {
    const m = memoria();
    expect((await procesar(m.repo, correo({ de: 'empresa@example.com', texto: 'Hola' }), iaFija({ esCliente: false }), c)).resultado).toBe('lead_creado');
    expect((await procesar(m.repo, correo({ de: 'info@lamontada.es', asunto: 'Re: presupuesto', texto: 'Te lo mando' }), null, c)).resultado).toBe('ignorado');
    expect((await procesar(m.repo, correo({ de: 'info@lamontada.es', asunto: 'Nueva solicitud · Boda', texto: 'Nombre: Eva\nEmail: eva.prueba@example.com' }), null, c)).canal).toBe('Web');
  });
  it('Nuestro teléfono en la respuesta citada no se toma por el del cliente (ni junta a dos clientes)', async () => {
    const m = memoria(), cita = '\n\nEl lun, 21 dic 2026 a las 10:00, La Montada (<info@lamontada.es>)\nescribió:\n> Llámanos al 692 311 097\n> o al 611 22 33 44';
    await procesar(m.repo, correo({ de: 'uno@example.com', asunto: 'Re: info', texto: `Perfecto, gracias${cita}` }), null, c);
    await procesar(m.repo, correo({ de: 'dos@example.com', asunto: 'Re: info', texto: `El 5 de mayo nos viene bien${cita}` }), null, c);
    expect(m.leads.map((l) => l.telefono)).toEqual(['', '']);
    expect(m.leads[1].fecha_evento).toBe('2027-05-05');
    expect(soloDelCliente('Hola, soy Ana, 612 345 678. Vi vuestro +34 692 311 097', 'Info')).toBe('Hola, soy Ana, 612 345 678. Vi vuestro');
    expect(soloDelCliente('Mira esto\nDe: Ana <ana@example.com>\nEnviado: lunes\nQuiero DJ', 'RV: consulta')).toContain('Quiero DJ');
  });
  it('Bandeja de entrada sin IA: entran los formularios, Meta y quien ya es un lead; lo demás espera a «Ventas»', async () => {
    const m = memoria(), e = { entrada: true };
    expect((await procesar(m.repo, correo({ de: 'solicitudes@bodas.net', asunto: 'Nueva solicitud', texto: BODASNET }), null, e)).resultado).toBe('lead_creado');
    expect((await procesar(m.repo, correo({ de: 'notification@facebookmail.com', asunto: 'Tienes un nuevo cliente potencial', texto: 'Nombre completo: Jorge Prieto\nCorreo electrónico: jorge.prueba@example.com' }), null, e)).resultado).toBe('lead_creado');
    expect((await procesar(m.repo, correo({ de: 'lucia.prueba@example.com', asunto: 'Re: hola', texto: 'Perfecto' }), null, e)).resultado).toBe('actividad');
    const duda = correo({ de: 'alguien@example.com', asunto: 'Consulta', texto: 'Os escribo por lo que hablamos ayer' });
    expect(await procesar(m.repo, duda, null, e)).toMatchObject({ resultado: 'ignorado', motivo: expect.stringContaining('Leads') });
    expect((await procesar(m.repo, duda, null, { ...c, reprocesar: true })).resultado).toBe('lead_creado');
    expect(m.leads).toHaveLength(3);
  });
  it('Bandeja de entrada sin IA: un correo normal que pide algo entra; proveedores y facturas no', async () => {
    const m = memoria(), e = { entrada: true };
    const r = async (asunto: string, texto: string, de: string) => (await procesar(m.repo, correo({ de, asunto, texto }), null, e)).resultado;
    expect(await r('Información', 'Hola, ¿tenéis disponibilidad el 5 de junio? Nos casamos en Toledo', 'virginia@example.com')).toBe('lead_creado');
    expect(await r('Factura diciembre', 'Te adjunto la factura del evento', 'prov@example.com')).toBe('ignorado');
    expect(await r('Colaboración', 'Os ofrecemos nuestros servicios de sonido', 'prov2@example.com')).toBe('ignorado');
    expect(m.leads).toHaveLength(1);
  });
  it('Bandeja de entrada: lo que se coló de verdad ya no entra, y lo que es un lead sí', async () => {
    const m = memoria(), e = { entrada: true };
    const r = async (de: string, asunto: string, texto: string) => (await procesar(m.repo, correo({ de, asunto, texto }), null, e)).resultado;
    const no: [string, string, string][] = [
      ['news@email.bodas.net', '¿Preparándote para 2027? Esto te interesa', 'Hola, La Montada Sound: Aquí está tu resumen mensual\n4 Solicitudes\nHas recibido 4 peticiones de potenciales clientes.'],
      ['noreply@bodas.net', '¡Recuerda! Solicitud de información {Bodas.net}', 'ANA PRUEBA se ha puesto en contacto con (LA MONTADA SOUND)\nEMAIL: ana@example.com'],
      ['tecnico@example.com', 'Re: TÉCNICO DE SONIDO DISPONIBLE', 'Hola, sí soy Freelance y estoy interesado en eventos eventuales.'],
      ['tecnico2@example.com', 'Técnico de sonido', 'Hola, busco trabajo como técnico de sonido para eventos. Me gustaría enviaros mi CV.'],
      ['david@canciones.example', 'Canciones personalizadas para vuestras bodas: ¿colaboramos?', 'Hacemos canciones personalizadas para bodas. Os escribo por si os encaja ofrecerlo a vuestros clientes.'],
      ['song@example.com', 'A quick listen to a new dancefloor song?', 'I would love you to listen to BABY: https://youtu.be/x . A song with rhythm for the dance floor.'],
      ['tienda@example.com', 'Chispas y humo para bodas · Polvo 11 € | Sonido Madrid', 'Máquinas de chispas para bodas y eventos al mejor precio. Polvo 11 €.'.repeat(12)],
      ['ads@facebookmail.com', 'Tu anuncio se ha aprobado', 'Tu anuncio «Story bodas» ya está en circulación.'],
    ];
    for (const x of no) expect([x[1], await r(...x)]).toEqual([x[1], 'ignorado']);
    expect(m.leads).toHaveLength(0);
    const si: [string, string, string][] = [
      ['a@example.com', 'Boda 2027', 'Hola, nos casamos en septiembre y nos gustaría saber qué packs tenéis'],
      ['b@empresa.example', 'Cena de empresa', 'Buenos días, estamos organizando la cena de Navidad y necesitamos sonido y pantallas para 200 personas.'],
      ['c@example.com', 'Casino', '¿Cuánto cuesta una mesa de ruleta para una fiesta?'],
    ];
    for (const x of si) expect([x[1], await r(...x)]).toEqual([x[1], 'lead_creado']);
  });
  it('Meta: «*Nombre:* Ana» se lee sin asteriscos. Bodas.net: nombre y fecha de la boda, no la del correo', async () => {
    const m = memoria(), e = { entrada: true };
    await procesar(m.repo, correo({ de: 'leads@example.com', asunto: 'Nuevo lead La Montada: boda - Ana Prueba', texto: 'Nuevo contacto del formulario de Meta.\n\n*Nombre:* Ana Prueba\n*Teléfono:* +34600111222\n*Email:* ana@example.com\n\n*Tipo de evento:* boda\n*Fecha:* 04/09/2027\n*Lugar:* Toledo' }), null, e);
    expect(m.leads[0]).toMatchObject({ nombre: 'Ana Prueba', zona: 'Toledo', fecha_evento: '2027-09-04', canal: 'Meta (anuncios)' });
    await procesar(m.repo, correo({ de: 'noreply@bodas.net', asunto: 'Solicitud de información {Bodas.net}', texto: 'Solicitud de información \n\n D \n\nDANIELA PRUEBA se ha puesto en contacto con (LA MONTADA SOUND) a\ntravés de Bodas.net.\n\n20/12/26 23:53 \n\n¡Hola! Nos casamos el 19/06/2027. \n\nSECTOR: Música / Madrid \n\nFECHA EVENTO: 19/06/2027 \n\nEMAIL: daniela@example.com \n\nTELÉFONO: 628 11 22 33' }), null, e);
    expect(m.leads[1]).toMatchObject({ nombre: 'Daniela Prueba', fecha_evento: '2027-06-19', email: 'daniela@example.com', servicios_ofrecidos: ['Audiovisual'] });
  });
  it('Horario para preguntar: lunes a sábado 8–21, domingo 10–17', () => {
    expect([enHorario('2026-12-28', '08:00'), enHorario('2026-12-28', '21:00'), enHorario('2027-01-02', '20:59'), enHorario('2026-12-27', '09:00'), enHorario('2026-12-27', '16:59')]).toEqual([true, false, true, false, true]);
  });
  it('Primer mensaje: sale una sola vez, lo apunta, y si falla el correo se puede repetir', async () => {
    const lead = { id: 'l1', numero: 5, nombre: 'Virginia Prueba', email: 'v@example.com', telefono: '', estado: 'pendiente', canal: 'Meta (anuncios)', servicio: 'boda', en_revision: true } as Lead;
    const claves = new Set<string>(), act: any[] = [];
    const db = { from: (t: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...lead }, error: null }) }) }),
      insert: (x: any) => { if (t === 'crm_envios') { if (claves.has(x.clave)) return Promise.resolve({ error: { code: '23505' } }); claves.add(x.clave); } else if (t === 'crm_actividades') act.push(x); return Promise.resolve({ data: null, error: null }); },
      delete: () => ({ eq: async (_: string, k: string) => { claves.delete(k); } }),
      update: (c: any) => ({ eq: async () => { Object.assign(lead, c); return { data: null, error: null }; } }),
    }) } as any;
    const salidas: string[] = [];
    expect((await enviarPrimera(db, 'l1', 'Hola', null, new Date('2026-12-28T11:00:00Z'), async () => false)).ok).toBe(false);
    const va = async (p: string) => { salidas.push(p); return true; };
    // Dos OK a la vez: solo sale uno.
    const dos = await Promise.all([enviarPrimera(db, 'l1', 'Hola', null, new Date('2026-12-28T11:00:00Z'), va), enviarPrimera(db, 'l1', 'Hola', null, new Date('2026-12-28T11:00:00Z'), va)]);
    expect(dos.filter((x) => x.ok)).toHaveLength(1);
    expect((await enviarPrimera(db, 'l1', 'Hola', null, new Date('2026-12-28T11:00:00Z'), va)).ok).toBe(false);
    expect(salidas).toEqual(['v@example.com']);
    expect(lead).toMatchObject({ en_revision: false, seguimientos: 1 }); expect(lead.primer_contacto).toBeTruthy(); expect(act).toHaveLength(1);
    expect(mensajeOK({ ...lead, primer_contacto: null }, 's', 0).correo?.html).toContain('Enhorabuena');
  });
  it('Disponibilidad: mira los eventos de La Montada de ese día; si falla la consulta, no afirma nada', async () => {
    const con = (data: any, error: any = null) => ({ from: () => ({ select: () => ({ lte: () => ({ or: async () => ({ data, error }) }) }) }) }) as any, l = { fecha_evento: '2027-06-12' };
    const ev = (linea_negocio: string) => ({ id: 'x', area: 'sound', tipo_evento: 'boda', fecha_evento: '2027-06-12', estado_pago: 'pendiente', linea_negocio });
    const ver = (db: any, x: any = l) => diaLibre(db, x, '2026-12-29');
    expect([await ver(con([])), await ver(con([ev('montada_sound')])), await ver(con([ev('dj')])), await ver(con(null, { message: 'x' })), await ver(con([]), { fecha_evento: null })]).toEqual([true, false, true, undefined, undefined]);
    // Un evento de varios días ocupa también los de en medio.
    expect(await ver(con([{ ...ev('montada_sound'), fecha_evento: '2027-06-11', fecha_fin: '2027-06-13' }]))).toBe(false);
  });
  it('Tras el OK: a los 15 minutos de escribir y siempre en horario', () => {
    const h = (e: string, a: string) => horaDeSalida(e, new Date(a)).toISOString().slice(0, 16);
    expect(h('2026-12-28T11:00:00Z', '2026-12-28T11:06:00Z')).toBe('2026-12-28T11:15');
    expect(h('2026-12-28T11:00:00Z', '2026-12-28T12:00:00Z')).toBe('2026-12-28T12:00');
    expect(h('2026-12-28T19:55:00Z', '2026-12-28T19:58:00Z')).toBe('2026-12-29T07:00'); // 21:10 en Madrid → 8:00
    expect(h('2027-01-02T20:30:00Z', '2027-01-02T21:00:00Z')).toBe('2027-01-03T09:00'); // sábado noche → domingo 10:00
  });
  it('Programado: espera, sale una vez y no sale si ya se contactó', async () => {
    const lead = { id: 'l1', numero: 5, nombre: 'V', email: 'v@example.com', telefono: '', estado: 'pendiente', canal: 'Web', servicio: 'boda', cliente_escribio_en: '2026-12-28T11:00:00Z' } as Lead;
    const filas = new Map<string, any>(), salidas: string[] = [], va = async (p: string) => { salidas.push(p); return true; };
    const envios = {
      insert: async (x: any) => (filas.has(x.clave) ? { error: { code: '23505' } } : (filas.set(x.clave, null), { error: null })),
      delete: () => ({ eq: async (_: string, k: string) => { filas.delete(k); } }),
      update: (c: any) => ({ eq: (_: string, k: string) => Object.assign(Promise.resolve({ error: null }).then((x) => { filas.set(k, c.resultado); return x; }), { eq: () => ({ select: async () => { filas.set(k, c.resultado); return { data: [{ clave: k }], error: null }; } }) }) }),
      select: () => ({ like: () => ({ eq: () => ({ limit: async () => ({ data: [...filas].filter(([, v]) => v?.estado === 'programado').map(([clave, resultado]) => ({ clave, resultado })), error: null }) }) }) }),
    };
    const db = { from: (t: string) => t === 'crm_envios' ? envios : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...lead }, error: null }) }) }), insert: async () => ({ data: null, error: null }), update: (c: any) => ({ eq: async () => { Object.assign(lead, c); return { data: null, error: null }; } }) } } as any;
    expect((await enviarPrimera(db, 'l1', 'Hola', null, new Date('2026-12-28T11:05:00Z'), va)).texto).toContain('hoy hacia las 12:15');
    expect(await enviarProgramados(db, new Date('2026-12-28T11:10:00Z'), va)).toBe(0);
    expect(await enviarProgramados(db, new Date('2026-12-28T11:15:00Z'), va)).toBe(1);
    expect(await enviarProgramados(db, new Date('2026-12-28T11:20:00Z'), va)).toBe(0);
    expect(salidas).toHaveLength(1); expect(lead.primer_contacto).toBe('2026-12-28');
    // Con el correo esperando su hora, elegir WhatsApp lo anula: un solo mensaje.
    lead.primer_contacto = null; lead.telefono = '600 111 222';
    filas.set('primera:l1', { estado: 'programado', texto: 'x', desde: '2026-12-28T11:00:00Z', quien: null });
    expect((await primeraWhatsApp(db, 'l1', 'Hola')).url).toBe('https://wa.me/34600111222?text=Hola');
    expect(await enviarProgramados(db, new Date('2026-12-28T12:00:00Z'), va)).toBe(0); expect(lead.primer_contacto).toBeTruthy();
    expect((await primeraWhatsApp(db, 'l1', 'Hola')).ok).toBe(false);
    filas.set('primera:l1', { estado: 'programado', texto: 'x', desde: '2026-12-28T11:00:00Z', quien: null });
    expect(await enviarProgramados(db, new Date('2026-12-28T12:00:00Z'), va)).toBe(0); expect(filas.get('primera:l1').estado).toBe('anulado');
  });
  it('Bandeja de entrada con IA: crea al cliente y descarta al proveedor', async () => {
    const m = memoria(), e = { entrada: true };
    expect((await procesar(m.repo, correo({ de: 'a@example.com', texto: 'Quiero un DJ' }), iaFija({}), e)).resultado).toBe('lead_creado');
    expect((await procesar(m.repo, correo({ de: 'b@example.com', texto: 'Factura' }), iaFija({ esCliente: false }), e)).resultado).toBe('ignorado');
  });
  it('Encuentra la carpeta de clientes por su nombre', () => {
    expect([carpetaClientes(['INBOX', 'Leads']), carpetaClientes(['LEADS', 'Ventas ']), carpetaClientes(['INBOX', 'Sent'])]).toEqual(['Leads', 'Ventas ', null]);
  });
  it('Diez leads a 7 días → un solo aviso con la lista, sin nombres', () => {
    const ls = Array.from({ length: 10 }, (_, i) => ({ id: `l${i}`, numero: i + 1, nombre: 'Nombre Privado', canal: 'Web', estado: 'pendiente', fecha: '2026-12-01', ultimo_contacto: '2026-12-10' }) as Lead);
    const m = mensajeSieteDias(ls, 'Julia', '2026-12-28');
    expect(m.titulo).toBe('10 leads esperan que les escribas');
    expect(m.correo?.html.match(/Lead #\d+/g)).toHaveLength(10); expect(m.correo?.html).not.toContain('Privado');
  });
  it('Con la contraseña rechazada no insiste cada 5 minutos', () => {
    expect([tocaLeer(undefined, '10:20'), tocaLeer(FALLO_CLAVE, '10:20'), tocaLeer(FALLO_CLAVE, '12:00'), tocaLeer(FALLO_CLAVE, '12:05')]).toEqual([true, false, true, false]);
  });
  it('Lee un correo en bruto: remitente con acentos, texto, adjuntos e identificador', async () => {
    const b = Buffer.from(['From: =?utf-8?B?THVjw61h?= <Lucia.Prueba@example.com>', 'To: info@lamontada.es', 'Subject: =?utf-8?Q?Informaci=C3=B3n?=', 'Message-ID: <abc@example.com>', 'Reply-To: lucia2@example.com', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=X', '', '--X', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', 'Quer=C3=ADa un DJ', '--X', 'Content-Type: application/pdf; name=plano.pdf', 'Content-Disposition: attachment; filename=plano.pdf', 'Content-Transfer-Encoding: base64', '', 'QUJD', '--X--', ''].join('\r\n'));
    expect(await leerBruto(b, new Date('2026-12-22T10:00:00Z'))).toMatchObject({ messageId: 'abc@example.com', de: 'lucia.prueba@example.com', deNombre: 'Lucía', asunto: 'Información', texto: expect.stringContaining('Quería un DJ'), cabeceras: { 'reply-to': 'lucia2@example.com' }, adjuntos: [{ nombre: 'plano.pdf', tam: 3 }], recibido: '2026-12-22T10:00:00.000Z' });
  });
});
