import {useEffect,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {Cloud,Loader2} from 'lucide-react';
import {supabase} from '../../lib/supabase';
import {syncPendientes} from '../../lib/invoiceSync';
import {useAuthStore} from '../../store/useAuthStore';
import {useStore} from '../../store/useStore';
import type {Factura} from '../../types';
const VUELTA:Record<string,string>={ok:'Google Drive conectado.',cancelado:'No has dado el permiso: Drive sigue sin conectar.',caducado:'El permiso ha caducado. Pulsa otra vez «Conectar Google Drive».',cuenta:'Esa cuenta de Google no ve la carpeta de facturas. Elige la cuenta de La Montada.',permiso:'Falta marcar la casilla de Google Drive al dar el permiso, o esa cuenta no puede escribir en la carpeta.',error:'No se ha podido conectar. Vuelve a intentarlo.'};
let terminado='';
/** Estado de la conexión con Drive y subida de las facturas que falten. Solo administración. */
export function ConectarDrive({pendientes}:{pendientes:Factura[]}){
 const admin=useAuthStore(s=>s.isAdmin());
 const [params,setParams]=useSearchParams();
 const [estado,setEstado]=useState<boolean|null>(null),[busy,setBusy]=useState(''),[aviso,setAviso]=useState(()=>params.has('state')?'Conectando con Google Drive…':''),[fallos,setFallos]=useState<string[]>([]);
 useEffect(()=>{if(!admin)return;
  const state=params.get('state');
  if(state){ // Vuelta de Google: el código sirve una vez, se quita de la dirección y se termina en el servidor.
   const code=params.get('code')??'';setParams(new URLSearchParams(),{replace:true});
   if(state===terminado)return;terminado=state;
   void supabase.functions.invoke('drive-connect',{body:{accion:'terminar',state,code}}).then(({data,error})=>{const r=error?'error':String(data?.resultado);setAviso(VUELTA[r]??VUELTA.error);setEstado(r==='ok');});
   return;
  }
  if(terminado)return;
  let on=true;void supabase.functions.invoke('drive-connect',{body:{accion:'estado'}}).then(({data,error})=>{if(on&&!error)setEstado(data?.conectado===true);});return()=>{on=false;};
 },[admin,params,setParams]);
 if(!admin)return null;
 const conectar=async()=>{setBusy('conectar');setAviso('');const {data,error}=await supabase.functions.invoke('drive-connect',{body:{accion:'conectar'}});if(error||!data?.url){setAviso(VUELTA.error);setBusy('');return;}window.location.assign(data.url);};
 const subir=async()=>{const lista=[...pendientes];setBusy(`Subiendo 0 de ${lista.length}…`);setAviso('');setFallos([]);
  try{const r=await syncPendientes(lista,(f,n)=>{useStore.setState(s=>({facturas:s.facturas.map(x=>x.id===f.id?f:x)}));setBusy(`Subiendo ${n} de ${lista.length}…`);});setAviso(`${r.ok} facturas guardadas en Drive.`);setFallos(r.fallos);}
  catch(e){setAviso(e instanceof Error?e.message:'No se pudo subir.');}finally{setBusy('');}};
 return <div className="space-y-2">
  {estado===false&&<div className="rounded-2xl bg-amber-50 text-amber-900 p-4 flex flex-wrap items-center justify-between gap-3"><span><strong className="block">Google Drive está desconectado</strong><span className="text-sm">No entran las facturas de gastos nuevas ni se suben las tuyas. Conéctalo con la cuenta de La Montada.</span></span><button type="button" className="btn btn-primary" disabled={!!busy} onClick={()=>void conectar()}><Cloud size={15}/>Conectar Google Drive</button></div>}
  {estado&&pendientes.length>0&&<div className="rounded-2xl bg-blue-50 p-4 flex flex-wrap items-center justify-between gap-3"><span><strong className="block">{pendientes.length} facturas sin guardar en Drive</strong><span className="text-sm">Las que ya estén en Drive con su número se enlazan, no se duplican.</span></span><button type="button" className="btn btn-primary" disabled={!!busy} onClick={()=>void subir()}>{busy?<Loader2 size={15} className="animate-spin"/>:<Cloud size={15}/>}{busy||'Guardar todas en Drive'}</button></div>}
  {aviso&&<p role="status" className="text-sm">{aviso}</p>}
  {fallos.length>0&&<ul role="alert" className="text-sm text-red-700">{fallos.map(f=><li key={f}>Factura {f}</li>)}</ul>}
 </div>;
}
