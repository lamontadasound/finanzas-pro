import {RespuestaPreparada} from '../../components/crm/RespuestaPreparada';
import {useEffect,useState} from 'react';
import {Link,useNavigate,useSearchParams} from 'react-router-dom';
import {motion} from 'framer-motion';
import {Plus,ChevronDown,Bell,Mail,Settings} from 'lucide-react';
import {PageHeader,YearStepper,Btn,Metric,Pill,Segmented,FormGroup,Field,Chips} from '../../components/kit';
import {fmtShort} from '../../utils/helpers';
import {defaultYear} from '../../components/kit/utils';
import {supabase} from '../../lib/supabase';
import {useAuthStore} from '../../store/useAuthStore';
import {Button2} from '../../components/ui2/Button';
import {Modal} from '../../components/ui/Modal';
import {ClientAvatar} from '../../components/studio/SoundCRMTable';
import {MetricasCRM} from '../../components/crm/MetricasCRM';
import {SERVICIOS_CRM} from '../../lib/crmSound';
import {leadToday,type Lead} from '../../lib/soundLeads';
import {CANALES,DIAS_CIERRE,MOTIVOS,PERSONAS_CRM,SERVICIOS_PEDIDOS,serviciosDe,textosServicio,sinSeguimiento,cerradoDelContacto,paraCerrar,diasSinEscribir,errorDeLead,errorDePerdida,escritoHoy,fechaBorrado,importeLead,mantener,metricasCRM,nombreLead,reabrir,seBorraPronto,textoRespuesta,tocaEscribir,type MotivoPerdida} from '../../lib/crm';
import {activarPush,pushActivo} from '../../lib/pushCrm';
import {useLeadsAviso} from '../../store/useLeadsAviso';
import {ETAPAS_LEAD,enRojo,marcarEtapa,momento,type EtapaLead} from '../../lib/crmAvisos';
import {ETIQUETA_REVISAR,enMadrid} from '../../lib/crmEntrada';

const VISIBLES=8;
type Vista='todos'|'volver'|'sin_asignar'|'borrado'|'pendiente'|'convertido'|'no_convertido'|'metricas'|'revision'|'sin_contactar';
const VISTAS_URL:Vista[]=['volver','pendiente','revision','sin_contactar','sin_asignar'];
const CANALES_CONTACTO=[['llamada','Llamada'],['whatsapp','WhatsApp'],['email','Email'],['bodasnet','Bodas.net']] as const;
type Actividad={id:string;creado_en:string;tipo:string;canal:string|null;texto:string};
const TIPO_EVENTO:Record<string,string>={boda:'Boda',corporativo:'Evento corporativo',privado:'Fiesta',alquiler:'Alquiler'};
const ahora=()=>new Date().toTimeString().slice(0,5);
const corta=(f:string)=>`${f.slice(8,10)}/${f.slice(5,7)}/${f.slice(0,4)}`;
/** Vacío, nulo y ausente son lo mismo al comparar. */
const norm=(v:unknown)=>JSON.stringify(v===''||v===undefined?null:v);
const ESTADOS={pendiente:['Pendiente','warning'],convertido:['Aceptado','positive'],no_convertido:['Perdido','negative'],cerrado:['Cerrado','neutral']} as const;
/** Lo que se puede elegir. «Cerrado» (sin saber el resultado) solo queda en leads antiguos. */
const RESULTADOS:Lead['estado'][]=['pendiente','convertido','no_convertido'];
const MOTIVOS_OPC=Object.entries(MOTIVOS).map(([value,label])=>({value:value as MotivoPerdida,label}));
const empty=():Lead=>({id:crypto.randomUUID(),nombre:'',email:'',telefono:'',contacto:'',nif:'',direccion:'',canal:'',canal_otro:'',recomendado_por:'',servicio:'otro',servicios_ofrecidos:[],estado:'pendiente',motivo:'',notas:'',fecha:leadToday(),hora_entrada:ahora(),cierre:null});

export function SoundProspects(){
 const uid=useAuthStore(s=>(s as {user?:{id:string}|null}).user?.id),create=useAuthStore(s=>s.canCreateLinea('montada_sound')),edit=useAuthStore(s=>s.canEditLinea('montada_sound')),remove=useAuthStore(s=>s.canDeleteLinea('montada_sound'));
 const [params]=useSearchParams(),refrescar=useLeadsAviso(s=>s.cargar);
 /** `ocultos`: eliminados de la lista; solo cuentan en las métricas. */
 const [rows,setRows]=useState<Lead[]>([]),[ocultos,setOcultos]=useState<Lead[]>([]),[inicio,setInicio]=useState<string|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[aviso,setAviso]=useState(''),[busy,setBusy]=useState(false);
 const [form,setForm]=useState<Lead|null>(null),[original,setOriginal]=useState<Lead|null>(null),[deleting,setDeleting]=useState<Lead|null>(null);
 const [perder,setPerder]=useState<{lead:Lead;motivo:MotivoPerdida|null;texto:string}|null>(null);
 const [vista,setVista]=useState<Vista>(VISTAS_URL.includes(params.get('vista') as Vista)?params.get('vista') as Vista:'todos'),[year,setYear]=useState(new Date().getFullYear()),[expanded,setExpanded]=useState(false);
 const [push,setPush]=useState(true);
 const navegar=useNavigate(),[,setParams]=useSearchParams();
 /** Quién soy en el CRM (para «Me lo quedo»), la actividad de la ficha abierta y el «¿Cómo está?» de los 7 días. */
 const [auto,setAuto]=useState<string|null>(null),[yo,setYo]=useState(''),[actividad,setActividad]=useState<Actividad[]>([]),[como,setComo]=useState<Lead|null>(null);
 const ahoraMadrid=(()=>{const m=enMadrid(new Date());return momento(m.fecha,m.hora);})();
 /** Cierre de varios leads: los elegidos a mano o «pendientes con más de X días sin actividad». */
 const [sel,setSel]=useState<Set<string>|null>(null);
 const [cierre,setCierre]=useState<{inactivos:boolean;dias:number;base:string[];ids:Set<string>;nota:string}|null>(null);
 const hoy=leadToday(),newRow=!!form&&!original;
 useEffect(()=>setExpanded(false),[vista,year]);
 useEffect(()=>{void pushActivo().then(setPush,()=>setPush(false));},[]);
 useEffect(()=>{let active=true;
  void supabase.from('sound_leads').select('*').order('fecha',{ascending:false}).then(({data,error:e})=>{if(active){if(e)setError(e.message);else{setRows((data??[]).filter((r:Lead&{eliminado?:boolean})=>!r.eliminado));setOcultos((data??[]).filter((r:Lead&{eliminado?:boolean})=>r.eliminado));setYear(defaultYear([...new Set((data??[]).map((r:Lead)=>Number(r.fecha.slice(0,4))).filter(Boolean))]));}setLoading(false);}});
  void supabase.from('crm_config').select('activo_desde').limit(1).then(({data})=>{if(active)setInicio((data as {activo_desde:string|null}[]|null)?.[0]?.activo_desde??null);});
  void supabase.from('crm_config').select('automatico,automatico_desde').limit(1).then(({data})=>{const c=(data as {automatico?:boolean;automatico_desde?:string|null}[]|null)?.[0];if(active)setAuto(c?.automatico&&c.automatico_desde?c.automatico_desde:null);});
  if(uid)void supabase.from('crm_personas').select('nombre').eq('usuario_id',uid).maybeSingle().then(({data:p})=>{if(active&&p)setYo((p as {nombre:string}).nombre);});
  return()=>{active=false;};},[uid]);

 // Enlaces de los avisos y del panel de correos: ?lead=…&accion=… y ?desde_correo=…
 useEffect(()=>{if(loading)return;const id=params.get('lead'),accion=params.get('accion'),correo=params.get('desde_correo');if(!id&&!correo)return;
  setParams(p=>{p.delete('lead');p.delete('accion');p.delete('desde_correo');return p;},{replace:true});
  if(correo){void supabase.from('crm_correos').select('de,de_nombre,asunto,texto,canal,datos').eq('id',correo).maybeSingle().then(({data})=>{if(!data)return;const d=(data.datos??{}) as Record<string,any>;setOriginal(null);setActividad([]);setForm({...empty(),nombre:d.nombre||data.de_nombre||'',email:d.email||data.de||'',telefono:d.telefono||'',canal:(CANALES as readonly string[]).includes(data.canal)?data.canal:'Email',fecha_evento:d.fechaEvento||null,zona:d.zona||'',invitados:d.invitados??null,servicios_ofrecidos:d.servicios??[],servicio:d.tipoEvento||'otro',notas:(d.mensaje||data.texto||'').slice(0,2000),origen:'correo'});});return;}
  const l=rows.find(r=>r.id===id);if(!l)return;
  if(accion==='estado'&&l.estado==='pendiente')setComo(l);else if(accion==='perdido'&&l.estado==='pendiente')setPerder({lead:l,motivo:null,texto:''});else if(accion==='convertido'&&l.estado==='pendiente')void convertir(l);else open(l);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[loading]);
 const apuntar=(l:Lead,tipo:string,texto:string,canal?:string)=>{if(uid)void supabase.from('crm_actividades').insert({lead_id:l.id,tipo,texto,canal:canal??null,usuario_id:uid}).then(()=>undefined);};
 const contactado=async(l:Lead,canal:string,etiqueta:string)=>{if(await cambiar(l,escritoHoy(l,hoy,ahora()),`${nombreLead(l)}: contactado hoy por ${etiqueta}.`))apuntar(l,'contactado',`Contactado por ${etiqueta}${yo?` (${yo})`:''}`,canal);};
 const meLoQuedo=async(l:Lead)=>{if(!yo){setError('Tu usuario no está en la lista de personas del CRM.');return;}if(await cambiar(l,{contacto:yo},`${nombreLead(l)}: ahora lo llevas tú.`))apuntar(l,'asignado',`${yo} se lo ha quedado`);};
 const aprobar=async(l:Lead)=>{if(await cambiar(l,{en_revision:false,aprobado_sin_cambios:true},`${nombreLead(l)}: aprobado.`))apuntar(l,'revision','Aprobado sin cambios');};
 const etapa=async(l:Lead,e:EtapaLead)=>{if(await cambiar(l,marcarEtapa(e,hoy),`${nombreLead(l)}: ${ETAPAS_LEAD[e].toLowerCase()}.`)){apuntar(l,'estado',ETAPAS_LEAD[e]);setComo(null);}};
 /** Convertido: se marca y se abre un evento nuevo con sus datos. */
 const convertir=async(l:Lead)=>{if(!await cambiar(l,{estado:'convertido',cierre:hoy},`${nombreLead(l)}: aceptado.`))return;apuntar(l,'estado','Aceptado');setComo(null);
  const q=new URLSearchParams({nuevo:'1',cliente:l.nombre,concepto:`${TIPO_EVENTO[l.servicio]??'Evento'} ${l.nombre}`,...(l.fecha_evento&&{fecha:l.fecha_evento}),...(TIPO_EVENTO[l.servicio]&&{tipo:TIPO_EVENTO[l.servicio]})});navegar(`/lineas/montada-sound/eventos?${q}`);};
 /** «Sin contactar» (en rojo): solo con el CRM automático encendido y leads que entraron desde entonces. */
 const rojo=(l:Lead)=>!!auto&&l.fecha>=auto&&enRojo(l,ahoraMadrid);
 const poner=(l:Lead)=>{setRows(old=>old.some(r=>r.id===l.id)?old.map(r=>r.id===l.id?l:r):[l,...old]);void refrescar(true);};
 /** Acción rápida: cambia solo esos campos. */
 const cambiar=async(l:Lead,c:Partial<Lead>,ok:string)=>{setBusy(true);setError('');setAviso('');const {data,error:e}=await supabase.from('sound_leads').update(c).eq('id',l.id).select().single();setBusy(false);if(e||!data){setError(e?.message??'No se pudo guardar.');return false;}poner(data as Lead);setAviso(ok);return true;};
 const save=async()=>{if(!form)return;setBusy(true);setError('');setAviso('');try{
  const mal=errorDeLead(form);if(mal)throw Error(mal);
  // Si escribe de nuevo un contacto cerrado, se reabre ese lead en vez de crear otro.
  const previo=newRow?cerradoDelContacto(rows,form):undefined;
  if(previo){const r=await supabase.from('sound_leads').update(reabrir(hoy)).eq('id',previo.id).eq('estado',previo.estado).select().single();if(r.error)throw r.error;poner(r.data);setForm(null);setAviso(`${nombreLead(previo)} ya estaba en el CRM como perdido: se ha reabierto como Pendiente.`);return;}
  if(form.primer_contacto&&form.primer_contacto<form.fecha)throw Error('El primer contacto no puede ser anterior a la solicitud.');
  if(form.ultimo_contacto&&form.primer_contacto&&form.ultimo_contacto<form.primer_contacto)throw Error('El último contacto no puede ser anterior al primero.');
  const perdido=form.estado==='no_convertido',conNota=perdido||form.estado==='cerrado',reabierto=form.estado==='pendiente'&&!!original&&original.estado!=='pendiente';
  const revisado=original?.en_revision?{en_revision:false,aprobado_sin_cambios:false}:{},sinRevisar=original?.revisar?.length?{revisar:[]}:{};
  const limpio:Lead={...form,...revisado,...sinRevisar,nombre:form.nombre.trim(),canal_otro:form.canal==='Otro'?form.canal_otro?.trim():'',recomendado_por:form.canal==='Recomendación'?form.recomendado_por?.trim():'',motivo_perdida:perdido?form.motivo_perdida:null,motivo:conNota?form.motivo.trim():'',cierre:form.estado==='pendiente'?null:form.cierre||hoy,...(reabierto?reabrir(hoy):{})};
  // En un lead que ya existe se guarda solo lo que ha cambiado.
  const cambios=original?Object.fromEntries(Object.entries(limpio).filter(([k,v])=>norm(v)!==norm(original[k as keyof Lead]))):limpio;
  if(original&&!Object.keys(cambios).length){setForm(null);return;}
  const r=original?await supabase.from('sound_leads').update(cambios).eq('id',form.id).select().single():await supabase.from('sound_leads').insert(cambios).select().single();
  if(r.error)throw r.error;poner(r.data);setForm(null);if(original?.en_revision)apuntar(original,'revision','Corregido y aprobado');
 }catch(e){setError((e as {message?:string})?.message||'No se pudo guardar');}finally{setBusy(false);}};
 const deleteRow=async()=>{if(!deleting)return;setBusy(true);setError('');const {error:e,data}=await supabase.from('sound_leads').delete().eq('id',deleting.id).select('id');if(e||!data?.length)setError(e?.message||'No se pudo borrar con tus permisos.');else{setRows(old=>old.filter(r=>r.id!==deleting.id));setDeleting(null);void refrescar(true);}setBusy(false);};
 const marcarPerdido=async()=>{if(!perder)return;const mal=errorDePerdida(perder.motivo,perder.texto);if(mal){setError(mal);return;}if(await cambiar(perder.lead,{estado:'no_convertido',motivo_perdida:perder.motivo,motivo:perder.texto.trim(),cierre:hoy},`${nombreLead(perder.lead)}: marcado como perdido.`))setPerder(null);};
 const lista=cierre?(cierre.inactivos?paraCerrar(rows,hoy,cierre.dias):rows.filter(r=>cierre.base.includes(r.id))):[];
 const elegidos=cierre?lista.filter(r=>cierre.ids.has(r.id)):[];
 const abrirCierre=(inactivos:boolean,ids:string[])=>{setError('');setCierre({inactivos,dias:DIAS_CIERRE,base:ids,ids:new Set(inactivos?paraCerrar(rows,hoy).map(r=>r.id):ids),nota:''});};
 const cerrarVarios=async()=>{if(!cierre||!elegidos.length)return;setBusy(true);setError('');setAviso('');
  const {data,error:e}=await supabase.from('sound_leads').update({estado:'no_convertido',motivo_perdida:'ghosting',motivo:cierre.nota.trim(),cierre:hoy,ultimo_aviso_en:null}).in('id',elegidos.map(r=>r.id)).eq('estado','pendiente').select();
  setBusy(false);if(e){setError(e.message);return;}
  const hechos=(data??[]) as Lead[];setRows(old=>old.map(r=>hechos.find(h=>h.id===r.id)??r));void refrescar(true);
  setAviso(hechos.length===1?`${nombreLead(hechos[0])}: perdido.`:`${hechos.length} leads marcados como perdidos.`);setCierre(null);setSel(null);};
 const conectarPush=async()=>{setBusy(true);setError('');setAviso('');try{setAviso(await activarPush());setPush(true);}catch(e){setError(e instanceof Error?e.message:'No se pudieron activar los avisos.');}finally{setBusy(false);}};

 const conOcultos=[...rows,...ocultos];
 const years=[...new Set(conOcultos.map(r=>Number(r.fecha.slice(0,4))).filter(Boolean))];
 const delAnio=conOcultos.filter(r=>!year||r.fecha.startsWith(String(year)));
 /** Los ya eliminados (30 días perdidos) solo cuentan en las métricas. */
 const aLaVista=rows.filter(r=>!r.anonimizado_en&&(!year||r.fecha.startsWith(String(year))));
 const por:Record<Exclude<Vista,'metricas'>,Lead[]>={
  // Perdido = cerrado. Los cerrados antiguos (sin saber el resultado) se ven ahí.
  todos:aLaVista.filter(r=>!sinSeguimiento(r)),pendiente:aLaVista.filter(r=>r.estado==='pendiente'),convertido:aLaVista.filter(r=>r.estado==='convertido'),no_convertido:aLaVista.filter(sinSeguimiento),
  // Lo que hay que hacer no depende del año elegido.
  volver:rows.filter(r=>tocaEscribir(r,hoy)).sort((a,b)=>diasSinEscribir(b,hoy)-diasSinEscribir(a,hoy)),
  sin_asignar:rows.filter(r=>!r.contacto.trim()&&!sinSeguimiento(r)),borrado:rows.filter(r=>seBorraPronto(r,hoy,inicio)),
  revision:rows.filter(r=>r.en_revision&&r.estado==='pendiente'),sin_contactar:rows.filter(r=>rojo(r)),
 };
 const etiquetas:[Exclude<Vista,'metricas'>,string][]=[['todos','Activos'],['revision','Pendiente de revisar'],['sin_contactar','Sin contactar'],['volver','Volver a escribir'],['sin_asignar','Sin asignar'],['borrado','Se eliminan pronto'],['pendiente','Pendientes'],['convertido','Aceptados'],['no_convertido','Perdidos']];
 const list=vista==='metricas'?[]:vista==='volver'?por.volver:[...por[vista]].sort((a,b)=>b.fecha.localeCompare(a.fecha));
 const total=metricasCRM(delAnio).total;
 const open=(r:Lead)=>{setOriginal(r);setForm({...r});setError('');setAviso('');setActividad([]);void supabase.from('crm_actividades').select('id,creado_en,tipo,canal,texto').eq('lead_id',r.id).order('creado_en',{ascending:false}).then(({data})=>setActividad(((data??[]) as Actividad[]).slice(0,30)));};
 const set=(c:Partial<Lead>)=>setForm(f=>f&&{...f,...c});
 const anonimo=!!form?.anonimizado_en;
 /** Al salir con cambios sin guardar se pregunta: antes se perdían sin avisar. */
 const cerrarFicha=()=>{if(busy)return;const inicial=original??{...empty(),id:form?.id,fecha:form?.fecha,hora_entrada:form?.hora_entrada};if(form&&!anonimo&&Object.entries(form).some(([k,v])=>norm(v)!==norm(inicial[k as keyof Lead]))&&!window.confirm('Hay cambios sin guardar. ¿Salir sin guardarlos?'))return;setForm(null);};
 const alerta=error&&<div role="alert" className="banner banner-danger mb-4">{error}</div>;
 return <div>
  <PageHeader title="CRM">
   {years.length>0&&<YearStepper year={year} years={years} onChange={setYear}/>}
   {!push&&<Btn disabled={busy} onClick={()=>void conectarPush()}><Bell size={16}/>Activar avisos</Btn>}
   <Link to="/lineas/montada-sound/crm/correos" className="btn btn-ghost"><Mail size={16}/>Correos</Link>
   {edit&&<Link to="/lineas/montada-sound/crm/ajustes" className="btn btn-ghost" aria-label="Ajustes del CRM"><Settings size={16}/>Ajustes</Link>}
   {create&&<Btn variant="primary" onClick={()=>{setOriginal(null);setForm(empty());setError('');setAviso('');}}><Plus size={16} strokeWidth={2.4}/>Nuevo contacto</Btn>}
  </PageHeader>
  {!form&&!perder&&!deleting&&!cierre&&!como&&alerta}
  {aviso&&<p role="status" className="text-[14px] text-ink-2 mb-4">{aviso}</p>}
  {loading?<p role="status" className="text-ink-3">Cargando…</p>:<div className="bento">
   <Metric label="Captados" value={total.total} kind="count"/>
   <Metric label="Aceptados" value={total.convertidos} kind="count" delay={0.03} tone="positive" foot={<>{Math.round(total.conversion)}% de todos{total.conversionConocida!=null&&<> · {Math.round(total.conversionConocida)}% con resultado</>}</>}/>
   <Metric label="Volver a escribir" value={por.volver.length} kind="count" delay={0.06} tone={por.volver.length?'warning':'neutral'} foot={<>1.ª respuesta: {textoRespuesta(total.respuestaHoras,total.respuestaExacta)}</>}/>
   <Metric label="Facturación ganada" value={total.importe} delay={0.09}/>

   <div className="span-full mt-2"><Segmented id="crm-ver" value={vista==='metricas'?'metricas':'leads'} onChange={v=>setVista(v==='metricas'?'metricas':'todos')} options={[{value:'leads',label:'Leads'},{value:'metricas',label:'Métricas'}]}/></div>
   {vista==='metricas'?<MetricasCRM leads={delAnio}/>:<>
   <div className="span-full"><Chips label="Ver" value={vista as Exclude<Vista,'metricas'>} onChange={setVista} options={etiquetas.filter(([v])=>!['borrado','revision','sin_contactar'].includes(v)||por[v].length>0).map(([v,l])=>({value:v,label:<>{l} <span className="opacity-60 num">{por[v].length}</span></>}))}/></div>
   {edit&&(vista==='todos'||vista==='pendiente'||vista==='volver')&&<div className="span-full flex flex-wrap items-center gap-2">
    {sel?<><span className="text-[14px] text-ink-2">{sel.size} {sel.size===1?'seleccionado':'seleccionados'}</span><Btn variant="primary" disabled={busy||!sel.size} onClick={()=>abrirCierre(false,[...sel])}>Marcar como perdidos</Btn><Btn variant="ghost" disabled={busy} onClick={()=>setSel(null)}>Cancelar</Btn></>
    :<><Btn variant="ghost" disabled={busy} onClick={()=>setSel(new Set())}>Seleccionar varios</Btn><Btn variant="ghost" disabled={busy} onClick={()=>abrirCierre(true,[])}>Perder los que no contestan…</Btn></>}
   </div>}
   <div className="span-full widget" style={{padding:0}}>
    {list.length===0?<p className="p-6 text-ink-3">{vista==='volver'?'Nadie espera respuesta: todo al día.':vista==='sin_asignar'?'Todos los leads tienen responsable.':'No hay contactos aquí.'}</p>:(expanded?list:list.slice(0,VISIBLES)).map((r,i)=>{const [estado,tono]=ESTADOS[r.estado],imp=importeLead(r),borra=fechaBorrado(r,inicio),nombre=nombreLead(r);return <div key={r.id} className="border-b border-black/[.06] last:border-b-0">
     <div className="flex items-center">{sel&&<label className="pl-4 py-3 flex items-center" aria-label={`Seleccionar ${nombre}`}><input type="checkbox" disabled={r.estado!=='pendiente'||!!r.anonimizado_en} checked={sel.has(r.id)} onChange={e=>{const n=new Set(sel);if(e.target.checked)n.add(r.id);else n.delete(r.id);setSel(n);}}/></label>}
     <motion.button onClick={()=>open(r)} className="list-row w-full" style={{borderBottom:0}} initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} transition={{type:'spring',bounce:0,duration:.45,delay:Math.min(i,12)*.02}}>
      <ClientAvatar name={nombre}/>
      <span className="list-main"><b>{nombre}</b><small>{[r.canal==='Otro'?r.canal_otro||'Otro':r.canal||'Sin canal',r.recomendado_por,r.contacto?`atiende ${r.contacto}`:'sin asignar',textosServicio(r).join(', '),r.fecha_evento&&`evento ${corta(r.fecha_evento)}`].filter(Boolean).join(' · ')}</small></span>
      <span className="hidden sm:flex flex-col items-end text-[12.5px] text-ink-3 mr-2"><span>Entró {corta(r.fecha)}</span>{r.estado==='pendiente'?<span>{diasSinEscribir(r,hoy)} d sin escribirle</span>:r.estado==='no_convertido'?<span>{r.motivo_perdida?MOTIVOS[r.motivo_perdida]:r.motivo}</span>:r.estado==='cerrado'&&r.cierre&&<span>Cerrado {corta(r.cierre)}</span>}</span>
      {imp!=null&&<span className="list-amount num hidden sm:flex">{fmtShort(Number(imp))}</span>}
      {r.en_revision&&r.estado==='pendiente'?<Pill tone="info">Pendiente de revisar</Pill>:rojo(r)&&<Pill tone="negative">Sin contactar</Pill>}
      {!!r.revisar?.length&&r.estado==='pendiente'&&<span className="mr-1"><Pill tone="warning">Revisar</Pill></span>}
      <Pill tone={tono}>{estado}</Pill>
     </motion.button></div>
     {edit&&!r.anonimizado_en&&(vista==='sin_asignar'||vista==='borrado'||(vista==='no_convertido'&&sinSeguimiento(r))||((vista==='volver'||vista==='pendiente'||vista==='revision'||vista==='sin_contactar')&&r.estado==='pendiente'))&&<div className="flex flex-wrap items-center gap-2 px-4 pb-3 -mt-1">
      {vista==='revision'?<><Btn variant="primary" disabled={busy} aria-label={`Aprobar ${nombre}`} onClick={()=>void aprobar(r)}>Aprobar</Btn><Btn disabled={busy} aria-label={`Corregir ${nombre}`} onClick={()=>open(r)}>Corregir</Btn>{!!r.revisar?.length&&<span className="text-[12.5px] text-ink-3">Revisar: {r.revisar.map(k=>ETIQUETA_REVISAR[k]??k).join(', ')}</span>}</>
      :vista==='sin_asignar'?<>{yo&&<Btn variant="primary" disabled={busy} onClick={()=>void meLoQuedo(r)}>Me lo quedo</Btn>}{PERSONAS_CRM.map(p=><button key={p} type="button" className="chip" disabled={busy} aria-label={`Asignar ${nombre} a ${p}`} onClick={()=>void cambiar(r,{contacto:p},`${nombre}: lo atiende ${p}.`)}>{p}</button>)}</>
      :vista==='borrado'?<><Btn disabled={busy} onClick={()=>void cambiar(r,mantener(r,hoy,inicio),`${nombre}: se mantiene 30 días más.`)}>Mantener 30 días más</Btn>{borra&&<span className="text-[12.5px] text-ink-3">Sus datos personales se borran el {corta(borra)}</span>}</>
      :vista==='no_convertido'?<><Btn disabled={busy} aria-label={`Reabrir ${nombre}`} onClick={()=>void cambiar(r,reabrir(hoy),`${nombre}: reabierto como Pendiente.`)}>Reabrir</Btn>{borra&&<span className="text-[12.5px] text-ink-3">Se elimina el {corta(borra)}</span>}</>
      :<><span className="text-[12.5px] text-ink-3">Contactado hoy:</span>{CANALES_CONTACTO.map(([c,t])=><button key={c} type="button" className="chip" disabled={busy} aria-label={`Contactado hoy por ${t}: ${nombre}`} onClick={()=>void contactado(r,c,t)}>{t}</button>)}
       <Btn disabled={busy} aria-label={`Escrito hoy a ${nombre}`} onClick={()=>void cambiar(r,escritoHoy(r,hoy,ahora()),`${nombre}: apuntado como escrito hoy.`).then(ok=>ok&&apuntar(r,'escrito','Escrito hoy'))}>Escrito hoy</Btn>
       {yo&&r.contacto.trim()!==yo&&<Btn variant="ghost" disabled={busy} onClick={()=>void meLoQuedo(r)}>Me lo quedo</Btn>}
       {r.ultimo_contacto&&diasSinEscribir(r,hoy)>=7&&<Btn variant="ghost" disabled={busy} onClick={()=>setComo(r)}>¿Cómo está?</Btn>}<Btn variant="ghost" disabled={busy} aria-label={`Perdido: ${nombre}`} onClick={()=>{setError('');setPerder({lead:r,motivo:null,texto:''});}}>Perdido</Btn></>}
     </div>}
    </div>;})}
    {list.length>VISIBLES&&<button type="button" onClick={()=>setExpanded(x=>!x)} aria-expanded={expanded} className="w-full py-3.5 text-[14px] font-medium text-ink-2 hover:text-ink border-t border-black/[.06] flex items-center justify-center gap-1.5">
     {expanded?'Ver menos':`Ver los ${list.length-VISIBLES} restantes`}<ChevronDown size={16} className={expanded?'rotate-180 transition-transform':'transition-transform'}/></button>}
   </div></>}
  </div>}
 <Modal isOpen={!!form} onClose={cerrarFicha} title={newRow?'Nuevo contacto CRM':`Ficha CRM${form?.numero?` · Lead #${form.numero}`:''}`} size="lg">{form&&<form noValidate onSubmit={e=>{e.preventDefault();void save();}}>
 <fieldset disabled={busy||anonimo||(!newRow&&!edit)}>
 {form.en_revision&&<p className="banner mb-4 text-[13.5px]">Entró por correo y está pendiente de revisar. Al guardar los cambios queda aprobado (corregido).</p>}
 {!!form.revisar?.length&&<p className="banner banner-warn mb-4 text-[13.5px]">Revisar: {form.revisar.map(k=>ETIQUETA_REVISAR[k]??k).join(', ')}. No estaba claro en el correo.</p>}
 {anonimo&&<p className="text-[14px] text-ink-3 mb-4">Los datos personales de este lead se borraron el {corta(form.anonimizado_en!)}. Solo queda lo necesario para las métricas.</p>}
 <FormGroup title="Servicio">
  <div className="field field-wide"><div className="chips" role="group" aria-label="Servicio">{SERVICIOS_PEDIDOS.map(sv=>{const xs=serviciosDe(form),on=xs.includes(sv);return <button key={sv} type="button" role="checkbox" aria-checked={on} className="chip" onClick={()=>set({servicios_ofrecidos:on?xs.filter(x=>x!==sv):[...xs,sv],...(on&&sv==='Audiovisual'&&{servicio:'otro'})})}>{sv}</button>;})}</div></div>
  {serviciosDe(form).includes('Audiovisual')&&<div className="field field-wide"><span className="field-label">¿Qué es?</span><Chips label="Tipo de evento" value={form.servicio} onChange={v=>set({servicio:v,...(!form.servicios_ofrecidos?.length&&{servicios_ofrecidos:['Audiovisual']})})} options={['boda','corporativo',...(['privado','alquiler'].includes(original?.servicio??'')?[original!.servicio]:[])].map(k=>({value:k,label:SERVICIOS_CRM[k as keyof typeof SERVICIOS_CRM]}))}/></div>}
  <Field label="Precio (€)"><input type="number" inputMode="decimal" min="0" step="0.01" className="input-form num" value={importeLead(form)??''} onChange={e=>{const n=e.target.value===''?null:Number(e.target.value);set(form.precio_acordado!=null?{precio_acordado:n,...(n==null&&{presupuesto_importe:null})}:{presupuesto_importe:n});}}/></Field>
  <Field label="Fecha del evento"><input type="date" className="input-form" value={form.fecha_evento??''} onChange={e=>set({fecha_evento:e.target.value||null})}/></Field>
  <Field label="Zona"><input className="input-form" placeholder="Municipio o provincia" value={form.zona??''} onChange={e=>set({zona:e.target.value})}/></Field>
  <Field label="Invitados"><input type="number" inputMode="numeric" min="0" step="1" className="input-form num" value={form.invitados??''} onChange={e=>set({invitados:e.target.value===''?null:Math.round(Number(e.target.value))})}/></Field>
 </FormGroup>
 <FormGroup title="Contacto">
  {!anonimo&&<Field label="Nombre" wide><input required className="input-form" value={form.nombre} onChange={e=>set({nombre:e.target.value})}/></Field>}
  <div className="field field-wide"><span className="field-label">Atiende</span><Chips label="Atiende" value={form.contacto} onChange={v=>set({contacto:v})} options={PERSONAS_CRM.map(p=>({value:p as string,label:p}))}/></div>
  <div className="field field-wide"><span className="field-label">Canal de entrada</span><Chips label="Canal de entrada" value={form.canal} onChange={v=>set({canal:v})} options={CANALES.map(c=>({value:c as string,label:c}))}/></div>
  {form.canal==='Recomendación'&&<Field label="¿Quién recomendó?" wide><input className="input-form" value={form.recomendado_por??''} onChange={e=>set({recomendado_por:e.target.value})}/></Field>}
  {form.canal==='Otro'&&<Field label="¿Qué canal?" wide><input className="input-form" value={form.canal_otro??''} onChange={e=>set({canal_otro:e.target.value})}/></Field>}
  {!anonimo&&<><Field label="Teléfono"><input type="tel" className="input-form" value={form.telefono} onChange={e=>set({telefono:e.target.value})}/></Field>
  <Field label="Email"><input type="email" className="input-form" value={form.email} onChange={e=>set({email:e.target.value})}/></Field>
  <Field label="NIF/CIF" wide><input className="input-form" value={form.nif} onChange={e=>set({nif:e.target.value})}/></Field></>}
  <Field label="Fecha de entrada"><input required type="date" className="input-form" value={form.fecha} onChange={e=>set({fecha:e.target.value})}/></Field>
  <Field label="Hora de entrada"><input type="time" className="input-form" value={form.hora_entrada?.slice(0,5)??''} onChange={e=>set({hora_entrada:e.target.value||null})}/></Field>
 </FormGroup>
 <FormGroup title="Seguimiento">
  <Field label="Primera respuesta"><input type="date" className="input-form" value={form.primer_contacto??''} onChange={e=>set({primer_contacto:e.target.value||null,hora_primer_contacto:null})}/></Field>
  <Field label="Último contacto" hint={form.seguimientos?`${form.seguimientos} ${form.seguimientos===1?'seguimiento':'seguimientos'}`:undefined}><input type="date" className="input-form" value={form.ultimo_contacto??''} onChange={e=>set({ultimo_contacto:e.target.value||null})}/></Field>
 </FormGroup>
 <FormGroup title="Resultado">
  <div className="field field-wide"><Chips label="Resultado" value={form.estado} onChange={v=>set({estado:v,cierre:v==='pendiente'?null:form.cierre||hoy})} options={(original?.estado==='cerrado'?[...RESULTADOS,'cerrado' as const]:RESULTADOS).map(v=>({value:v,label:ESTADOS[v][0]}))}/></div>
  {form.estado==='no_convertido'&&<>
   <div className="field field-wide"><span className="field-label">Motivo</span><Chips label="Motivo" value={form.motivo_perdida??('' as MotivoPerdida)} onChange={v=>set({motivo_perdida:v})} options={MOTIVOS_OPC}/></div>
   {!anonimo&&<Field label={form.motivo_perdida==='otro'?'¿Cuál?':'Detalle (opcional)'} wide><input className="input-form" value={form.motivo} onChange={e=>set({motivo:e.target.value})}/></Field>}
  </>}
  {form.estado==='cerrado'&&<p className="field field-wide text-[13px] text-ink-3">Se cerró sin saber el resultado. Si lo sabes, elige Aceptado o Perdido. A los 30 días se elimina y quedan sus métricas.</p>}
  {form.estado==='no_convertido'&&<p className="field field-wide text-[13px] text-ink-3">A los 30 días se elimina de la lista y solo quedan sus métricas.</p>}
  {form.estado==='cerrado'&&!anonimo&&<Field label="Nota (opcional)" wide><input className="input-form" value={form.motivo} onChange={e=>set({motivo:e.target.value})}/></Field>}
  {!anonimo&&<Field label="Comentarios" wide><textarea className="input-form" rows={3} value={form.notas} onChange={e=>set({notas:e.target.value})}/></Field>}
 </FormGroup>
 </fieldset>
 {!newRow&&edit&&!anonimo&&form.estado==='pendiente'&&<RespuestaPreparada key={form.id} lead={form}/>}
 {!newRow&&actividad.length>0&&<FormGroup title="Actividad"><ul className="field field-wide text-[13px] text-ink-2 space-y-1">{actividad.map(a=><li key={a.id}><span className="text-ink-3 num">{new Date(a.creado_en).toLocaleString('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</span> · {a.texto}</li>)}</ul></FormGroup>}
 {alerta}
 <div className="sheet-actions">{original&&remove&&<Btn type="button" variant="danger" size="lg" disabled={busy} onClick={()=>{const r=original;setForm(null);setDeleting(r);}}>Borrar</Btn>}{!anonimo&&(newRow?create:edit)&&<Btn type="submit" variant="primary" size="lg" disabled={busy}>Guardar contacto</Btn>}</div>
</form>}</Modal>
 <Modal isOpen={!!perder} onClose={()=>!busy&&setPerder(null)} title={perder?`¿Por qué se ha perdido ${nombreLead(perder.lead)}?`:''}>{perder&&<form onSubmit={e=>{e.preventDefault();void marcarPerdido();}}>
  <Chips label="Motivo de la pérdida" value={perder.motivo??('' as MotivoPerdida)} onChange={m=>setPerder({...perder,motivo:m})} options={MOTIVOS_OPC}/>
  {perder.motivo&&<div className="mt-4"><Field label={perder.motivo==='otro'?'¿Cuál?':'Detalle (opcional)'} wide><input className="input-form" value={perder.texto} onChange={e=>setPerder({...perder,texto:e.target.value})}/></Field></div>}
  <div className="mt-4">{alerta}</div>
  <div className="sheet-actions"><Btn type="submit" variant="primary" size="lg" disabled={busy}>Marcar como perdido</Btn></div>
 </form>}</Modal>
 <Modal isOpen={!!cierre} onClose={()=>!busy&&setCierre(null)} title={cierre?.inactivos?'Pendientes que no contestan':'Marcar como perdidos'} size="md">{cierre&&<form onSubmit={e=>{e.preventDefault();void cerrarVarios();}}>
  <p className="text-[13.5px] text-ink-2 mb-3">Pasan a Perdido con el motivo «Ghosting (dejó de contestar)». A los 30 días se eliminan y solo quedan sus métricas. Antes se pueden reabrir.</p>
  {cierre.inactivos&&<div className="mb-3"><Field label="Días sin actividad (como mínimo)"><input type="number" min="1" step="1" className="input-form num" value={cierre.dias} onChange={e=>{const d=Math.max(1,Math.round(Number(e.target.value)||1));setCierre({...cierre,dias:d,ids:new Set(paraCerrar(rows,hoy,d).map(r=>r.id))});}}/></Field></div>}
  {lista.length===0?<p className="text-ink-3 text-[14px]">No hay pendientes con {cierre.dias} días o más sin actividad.</p>:<div className="max-h-[320px] overflow-y-auto border border-black/[.06] rounded-xl">{lista.map(r=><label key={r.id} className="list-row cursor-pointer"><input type="checkbox" className="mr-3" checked={cierre.ids.has(r.id)} onChange={e=>{const n=new Set(cierre.ids);if(e.target.checked)n.add(r.id);else n.delete(r.id);setCierre({...cierre,ids:n});}}/><span className="list-main"><b>{nombreLead(r)}</b><small>{[r.canal||'Sin canal',r.contacto?`atiende ${r.contacto}`:'sin asignar',`entró ${corta(r.fecha)}`].join(' · ')}</small></span><span className="text-[12.5px] text-ink-3">{diasSinEscribir(r,hoy)} d sin actividad</span></label>)}</div>}
  <div className="mt-3"><Field label="Nota (opcional)" wide><input className="input-form" value={cierre.nota} onChange={e=>setCierre({...cierre,nota:e.target.value})}/></Field></div>
  <div className="mt-3">{alerta}</div>
  <div className="sheet-actions"><Btn type="button" size="lg" disabled={busy} onClick={()=>setCierre(null)}>Cancelar</Btn><Btn type="submit" variant="primary" size="lg" disabled={busy||!elegidos.length}>{elegidos.length===1?'Marcar 1 como perdido':`Marcar ${elegidos.length} como perdidos`}</Btn></div>
 </form>}</Modal>
 <Modal isOpen={!!como} onClose={()=>!busy&&setComo(null)} title={como?`¿Cómo está ${nombreLead(como)}?`:''}>{como&&<div>
  <p className="text-[13.5px] text-ink-2 mb-3">Lleva {diasSinEscribir(como,hoy)} días sin un contacto apuntado. «Sigue en conversación» y «Presupuesto enviado» vuelven a contar 7 días.</p>
  <div className="flex flex-wrap gap-2">{(Object.keys(ETAPAS_LEAD) as EtapaLead[]).map(e=><Btn key={e} disabled={busy} variant={e==='conversacion'?'primary':'secondary'} onClick={()=>void etapa(como,e)}>{ETAPAS_LEAD[e]}</Btn>)}
   <Btn disabled={busy} onClick={()=>void convertir(como)}>Aceptado (crear el evento)</Btn>
   <Btn variant="ghost" disabled={busy} onClick={()=>{const l=como;setComo(null);setPerder({lead:l,motivo:null,texto:''});}}>Perdido</Btn></div>
  {error&&<p role="alert" className="mt-3">{error}</p>}
 </div>}</Modal>
 <Modal isOpen={!!deleting} onClose={()=>!busy&&setDeleting(null)} title="Borrar contacto CRM"><p>¿Borrar a {deleting&&nombreLead(deleting)}? Su ficha independiente en Clientes no se modifica.</p><div className="flex gap-2 mt-4"><Button2 disabled={busy} onClick={()=>setDeleting(null)}>Cancelar</Button2><Button2 disabled={busy} variant="danger" onClick={deleteRow}>Confirmar borrado</Button2></div>{error&&<p role="alert">{error}</p>}</Modal>
 </div>;
}
