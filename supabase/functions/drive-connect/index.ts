import {createClient} from 'npm:@supabase/supabase-js@2.107.0';
import {json} from '../_shared/http.ts';
import {RAIZ,tokenDrive} from '../_shared/driveToken.ts';
// Conecta Google Drive desde la app: la persona autoriza en Google y el permiso se guarda solo en el servidor.
// Sin verificación de JWT en la puerta (Google vuelve sin sesión): el POST comprueba administrador y la vuelta, un código de un solo uso.
const APP=Deno.env.get('APP_URL')??'https://finanzas-pro10.vercel.app';
const url=Deno.env.get('SUPABASE_URL')!,VUELTA=`${url}/functions/v1/drive-connect`;
const servicio=()=>createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const volver=(r:string)=>new Response(null,{status:303,headers:{Location:`${APP}/contabilidad/facturas?drive=${r}`,'Cache-Control':'no-store'}});
async function vuelta(q:URLSearchParams){
 const state=q.get('state')??'',code=q.get('code')??'';
 if(!/^[\w-]{20,}$/.test(state))return volver('error');
 const db=servicio();
 // Un solo uso: se borra al leerlo y tiene que seguir vigente.
 const {data}=await db.from('drive_conexion').update({estado:null,estado_caduca:null}).eq('id',1).eq('estado',state).gt('estado_caduca',new Date().toISOString()).select('estado_por');
 if(!data?.length)return volver('caducado');
 if(!code)return volver('cancelado');
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:Deno.env.get('GOOGLE_CLIENT_ID')!,client_secret:Deno.env.get('GOOGLE_CLIENT_SECRET')!,redirect_uri:VUELTA,grant_type:'authorization_code'})});
 const t=await r.json().catch(()=>null);
 if(!r.ok||!t?.refresh_token||!t?.access_token)return volver('error');
 // Tiene que ser la cuenta que puede escribir en la carpeta de facturas.
 const c=await fetch(`https://www.googleapis.com/drive/v3/files/${RAIZ()}?fields=capabilities(canAddChildren)&supportsAllDrives=true`,{headers:{Authorization:`Bearer ${t.access_token}`}});
 const f=c.ok?await c.json():null;
 if(!f?.capabilities?.canAddChildren)return volver(c.status===403?'permiso':'cuenta');
 const {error}=await db.from('drive_conexion').update({refresh_token:t.refresh_token,conectado_por:data[0].estado_por,conectado_en:new Date().toISOString()}).eq('id',1);
 return volver(error?'error':'ok');
}
async function pedir(req:Request){
 const caller=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')??''}}});
 const {data:{user},error}=await caller.auth.getUser();if(error||!user)return json({error:'Sesión no válida.'},401);
 const {data:admin}=await caller.rpc('is_admin',{p_user_id:user.id});if(admin!==true)return json({error:'Solo un administrador puede conectar Drive.'},403);
 const db=servicio(),{accion}=await req.json().catch(()=>({}));
 if(accion==='estado'){
  try{return json({conectado:!!await tokenDrive(db,'https://www.googleapis.com/auth/drive.readonly')});}catch{return json({conectado:false});}
 }
 if(accion!=='conectar')return json({error:'Acción desconocida.'},400);
 const state=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const {error:e}=await db.from('drive_conexion').update({estado:state,estado_por:user.id,estado_caduca:new Date(Date.now()+15*60_000).toISOString()}).eq('id',1);
 if(e)return json({error:'No se ha podido empezar. Reintenta.'},500);
 return json({url:`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({client_id:Deno.env.get('GOOGLE_CLIENT_ID')!,redirect_uri:VUELTA,response_type:'code',scope:'https://www.googleapis.com/auth/drive',access_type:'offline',prompt:'consent select_account',state})}`});
}
Deno.serve(async req=>{
 if(req.method==='GET'){try{return await vuelta(new URL(req.url).searchParams);}catch{return volver('error');}}
 const origin=req.headers.get('origin'),allowed=(Deno.env.get('ALLOWED_ORIGINS')??'https://finanzas-pro10.vercel.app').split(',').map(s=>s.trim());
 if(origin&&!allowed.includes(origin))return new Response('Origen no permitido',{status:403});
 const h:Record<string,string>={'Vary':'Origin','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS',...(origin?{'Access-Control-Allow-Origin':origin}:{})};
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:h});
 let r:Response;try{r=req.method==='POST'?await pedir(req):json({error:'Método no permitido'},405);}catch{r=json({error:'No se pudo completar. Reintenta.'},500);}
 Object.entries(h).forEach(([k,v])=>r.headers.set(k,v));return r;
});
