import {listChildren} from '../drive-invoice-archive/catalog.ts';
const FOLDER='application/vnd.google-apps.folder';
export const MESES=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const TRIMESTRES=['Primer Trimestre','Segundo Trimestre','Tercer Trimestre','Cuarto Trimestre'];
const igual=(a:string,b:string)=>a.trim().toLowerCase()===b.toLowerCase();
type Hijo={id:string;name:string;mimeType:string};
async function crear(token:string,parent:string,name:string):Promise<string>{
 const r=await fetch('https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({name,mimeType:FOLDER,parents:[parent]})});
 const d=r.ok?await r.json():null;if(!d?.id)throw new Error('No se pudo crear la carpeta del mes en Drive.');return d.id;
}
/** Carpeta del mes (Año / Trimestre / Mes, con «Gastos» dentro). Crea solo lo que falte, con los nombres de siempre. */
export async function carpetaDelMes(token:string,raiz:string,anio:number,mes:number):Promise<{mes:{id:string;nombre:string};gastos:{id:string;nombre:string}}>{
 const carpetas=async(p:string):Promise<Hijo[]>=>(await listChildren(token,p)).filter(f=>f.mimeType===FOLDER);
 const year=(await carpetas(raiz)).find(f=>igual(f.name,String(anio)))?.id??await crear(token,raiz,String(anio));
 const enAnio=await carpetas(year),nombre=MESES[mes-1],tri=TRIMESTRES[Math.floor((mes-1)/3)];
 let month=enAnio.find(f=>igual(f.name,nombre)),trimestre=enAnio.find(f=>igual(f.name,tri))?.id;
 if(!month)for(const q of enAnio.filter(f=>/trimestre/i.test(f.name))){month=(await carpetas(q.id)).find(f=>igual(f.name,nombre));if(month)break;}
 if(!month){trimestre??=await crear(token,year,tri);month={id:await crear(token,trimestre,nombre),name:nombre,mimeType:FOLDER};}
 const g=(await carpetas(month.id)).find(f=>/^gastos\b/i.test(f.name))??{id:await crear(token,month.id,'Gastos'),name:'Gastos'};
 return {mes:{id:month.id,nombre:month.name},gastos:{id:g.id,nombre:g.name}};
}
