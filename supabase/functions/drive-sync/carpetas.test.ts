import {afterEach,expect,it,vi} from 'vitest';
import {carpetaDelMes} from './carpetas';
type N={id:string;name:string;parent:string};
function drive(nodos:N[]){let n=0;const creadas:string[]=[];vi.stubGlobal('fetch',vi.fn(async(u:string,o?:RequestInit)=>{
 if(o?.method==='POST'){const b=JSON.parse(String(o.body));const x={id:`n${++n}`,name:b.name,parent:b.parents[0]};nodos.push(x);creadas.push(b.name);return new Response(JSON.stringify({id:x.id}));}
 const p=decodeURIComponent(new URL(u).searchParams.get('q')!).match(/^'([^']+)'/)![1];
 return new Response(JSON.stringify({files:nodos.filter(x=>x.parent===p).map(x=>({...x,mimeType:'application/vnd.google-apps.folder'}))}));}));return creadas;}
afterEach(()=>vi.unstubAllGlobals());
it('Usa las carpetas que ya hay, también dentro del trimestre',async()=>{
 const c=drive([{id:'a',name:'2026',parent:'raiz'},{id:'t',name:'Cuarto Trimestre',parent:'a'},{id:'d',name:'Diciembre',parent:'t'},{id:'g',name:'Gastos',parent:'d'}]);
 expect(await carpetaDelMes('x','raiz',2026,12)).toEqual({mes:{id:'d',nombre:'Diciembre'},gastos:{id:'g',nombre:'Gastos'}});expect(c).toEqual([]);
});
it('Año nuevo: crea año, trimestre, mes y gastos una sola vez',async()=>{
 const c=drive([{id:'a',name:'2026',parent:'raiz'}]);
 await carpetaDelMes('x','raiz',2027,1);expect(c).toEqual(['2027','Primer Trimestre','Enero','Gastos']);
 await carpetaDelMes('x','raiz',2027,2);expect(c.slice(4)).toEqual(['Febrero','Gastos']);
});
