import {obtenerAccessToken,obtenerTokenOAuth} from '../drive-sync/googleDrive.ts';
export const RAIZ=()=>Deno.env.get('DRIVE_ARCHIVE_ROOT_ID')??'1CtKBXtEeBZdMSmo2bER5SODsF9NScpXC';
/** Acceso a Drive: primero el permiso dado desde la app («Conectar Google Drive»); si no hay, el de las variables. */
// deno-lint-ignore no-explicit-any
export async function tokenDrive(service:any,scope?:string):Promise<string|null>{
 const {data}=await service.from('drive_conexion').select('refresh_token').eq('id',1).maybeSingle();
 const refresh=data?.refresh_token??Deno.env.get('GOOGLE_REFRESH_TOKEN'),sa=Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
 if(!refresh&&!sa)return null;
 return refresh?obtenerTokenOAuth(Deno.env.get('GOOGLE_CLIENT_ID')!,Deno.env.get('GOOGLE_CLIENT_SECRET')!,refresh):obtenerAccessToken(JSON.parse(sa!),scope);
}
