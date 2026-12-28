import {createClient} from 'npm:@supabase/supabase-js@2.107.0';
import {serve,json} from '../_shared/http.ts';
import {RAIZ,tokenDrive} from '../_shared/driveToken.ts';
// Conecta Google Drive desde la app: la persona autoriza en Google, Google vuelve a la app y el permiso se guarda solo en el servidor.
const url=Deno.env.get('SUPABASE_URL')!,VUELTA=`${Deno.env.get('APP_URL')??'https://finanzas-pro10.vercel.app'}/contabilidad/facturas`;
serve(async req=>{
 const caller=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')??''}}});
 const {data:{user},error}=await caller.auth.getUser();if(error||!user)return json({error:'Sesión no válida.'},401);
 const {data:admin}=await caller.rpc('is_admin',{p_user_id:user.id});if(admin!==true)return json({error:'Solo un administrador puede conectar Drive.'},403);
 const db=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!),{accion,state:st,code}=await req.json();
 if(accion==='estado'){
  try{return json({conectado:!!await tokenDrive(db,'https://www.googleapis.com/auth/drive.readonly')});}catch{return json({conectado:false});}
 }
 if(accion==='conectar'){
  const state=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const {error:e}=await db.from('drive_conexion').update({estado:state,estado_por:user.id,estado_caduca:new Date(Date.now()+15*60_000).toISOString()}).eq('id',1);
  if(e)return json({error:'No se ha podido empezar. Reintenta.'},500);
  return json({url:`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({client_id:Deno.env.get('GOOGLE_CLIENT_ID')!,redirect_uri:VUELTA,response_type:'code',scope:'https://www.googleapis.com/auth/drive',access_type:'offline',prompt:'consent select_account',state})}`});
 }
 if(accion!=='terminar'||typeof st!=='string'||!/^[\w-]{20,}$/.test(st))return json({error:'Acción desconocida.'},400);
 // Un solo uso, vigente y de la misma persona que lo pidió.
 const {data}=await db.from('drive_conexion').update({estado:null,estado_caduca:null}).eq('id',1).eq('estado',st).eq('estado_por',user.id).gt('estado_caduca',new Date().toISOString()).select('id');
 if(!data?.length)return json({resultado:'caducado'});
 if(typeof code!=='string'||!code)return json({resultado:'cancelado'});
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:Deno.env.get('GOOGLE_CLIENT_ID')!,client_secret:Deno.env.get('GOOGLE_CLIENT_SECRET')!,redirect_uri:VUELTA,grant_type:'authorization_code'})});
 const t=await r.json().catch(()=>null);
 if(!r.ok||!t?.refresh_token||!t?.access_token)return json({resultado:'error'});
 // Tiene que ser la cuenta que puede escribir en la carpeta de facturas.
 const c=await fetch(`https://www.googleapis.com/drive/v3/files/${RAIZ()}?fields=capabilities(canAddChildren)&supportsAllDrives=true`,{headers:{Authorization:`Bearer ${t.access_token}`}});
 const f=c.ok?await c.json():null;
 if(!f?.capabilities?.canAddChildren)return json({resultado:c.status===403?'permiso':'cuenta'});
 const {error:e2}=await db.from('drive_conexion').update({refresh_token:t.refresh_token,conectado_por:user.id,conectado_en:new Date().toISOString()}).eq('id',1);
 return json({resultado:e2?'error':'ok'});
});
