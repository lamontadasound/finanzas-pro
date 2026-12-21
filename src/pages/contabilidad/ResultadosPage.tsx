import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {PageHeader,Widget,Segmented} from '../../components/kit';
import {ResultadosSwitch} from '../../components/kit/ResultadosSwitch';
import {supabase} from '../../lib/supabase';
import {useAuthStore} from '../../store/useAuthStore';
import {useStore} from '../../store/useStore';
import {usePermittedFinancialData} from '../../hooks/usePermittedFinancialData';
import {driveAccounting,accountingTotals,type AccountingFile} from '../../lib/driveAccounting';
import type {DriveExpenseAmount} from '../../lib/driveExpenses';
import {soundResultsDeSublinea,soundResultsPorSublinea} from '../../lib/resultados';
import {FiltroSublineas,DesgloseSublineas} from '../../components/kit/Sublineas';
import {TrimestresSound} from '../../components/resultados/TrimestresSound';
import type {FiltroSublinea} from '../../lib/sublineas';
export function ResultadosPage({soundOnly=false}:{soundOnly?:boolean}){
 const {ingresos,gastos,gastosEvento,facturas,lineasVisibles}=usePermittedFinancialData();
 const user=useAuthStore(s=>s.user?.id);
 const movimientosSocios=useStore(s=>s.movimientosSocios);
 const equipo=useStore(s=>s.equipo);
 const cap={movimientos:movimientosSocios,facturas};
 const [selectedSource,setSource]=useState('drive'),[view,setView]=useState('resultados'),[year,setYear]=useState(String(new Date().getFullYear())),[sub,setSub]=useState<FiltroSublinea>('todas');
 const [drive,setDrive]=useState<{owner:string|undefined;files:AccountingFile[];expenses:DriveExpenseAmount[];incomes:DriveExpenseAmount[]}|null>(null),[error,setError]=useState('');
 useEffect(()=>{if(soundOnly)return;let active=true;Promise.all([supabase.from('drive_invoice_files').select('*'),supabase.from('drive_expense_amounts').select('*'),supabase.from('drive_income_amounts').select('*')]).then(([f,e,i])=>{if(!active)return;if(f.error||e.error||i.error){setError('No se pudieron cargar los importes de Drive.');return;}setError('');setDrive({owner:user,files:f.data??[],expenses:e.data??[],incomes:i.data??[]});}).catch(()=>{if(active)setError('No se pudieron cargar los importes de Drive.');});return()=>{active=false;};},[user,soundOnly]);
 const source=soundOnly?'sound':selectedSource;
 const files=drive?.owner===user?drive?.files??[]:[];
 const rows=driveAccounting(files,drive?.expenses??[],facturas,drive?.incomes??[]).filter(r=>year==='todos'||String(r.anio)===year);
 const sound=soundResultsDeSublinea(ingresos,gastos,gastosEvento,year,sub,cap),porSublinea=soundOnly?soundResultsPorSublinea(ingresos,gastos,gastosEvento,year,cap):[],totals=source==='drive'?accountingTotals(rows):sound;
 const years=[...new Set([new Date().getFullYear(),...files.map(f=>f.anio),...ingresos.map(i=>Number(i.fechaEvento?.slice(0,4))),...gastos.map(g=>Number(g.fecha.slice(0,4)))])].filter(Boolean).sort((a,b)=>b-a);
 // Número fijo (sin animación): el contador animado no se pinta en Safari con este tamaño.
 const card=(label:string,value:number,tone?:string)=><Widget title={label}><p className={`num text-2xl font-semibold ${tone??''}`}>{eur2(value)}</p></Widget>;
 const eur2=(n:number)=>(Number.isFinite(n)?n:0).toLocaleString('es-ES',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:'always'} as Intl.NumberFormatOptions);
 return <div className="space-y-5"><PageHeader title="Resultados">{soundOnly&&<ResultadosSwitch/>}<Link className="btn btn-secondary" to="/contabilidad/facturas">Ver facturas</Link></PageHeader>
 <div className="flex flex-wrap gap-3">{!soundOnly&&<Segmented id="results-source" value={source} onChange={setSource} options={[{value:'drive',label:'Facturas de Drive'},...(lineasVisibles.includes('montada_sound')?[{value:'sound',label:'La Montada'}]:[])]}/>} <select aria-label="Año" className="input-form max-w-40" value={year} onChange={e=>setYear(e.target.value)}><option value="todos">Todos los años</option>{years.map(y=><option key={y}>{y}</option>)}</select></div>
 <Segmented id="results-view" value={view} onChange={setView} options={[{value:'resultados',label:'Estado de resultados'},...(source==='sound'?[{value:'trimestres',label:'Por trimestre'}]:[]),{value:'balance',label:'Balance'}]}/>
 {source==='sound'&&<FiltroSublineas value={sub} onChange={setSub}/>}
 {source==='drive'&&error?<p role="alert">{error}</p>:source==='drive'&&(!drive||drive.owner!==user)?<p role="status">Cargando importes…</p>:<>
 <p className="text-sm text-ink-3">{source==='drive'?'Solo documentos del archivo Drive; agrupados por el mes de su carpeta.':'Actividad de La Montada. Criterio: cada evento y sus gastos cuentan en la fecha del evento; los gastos generales, en su fecha. Es el mismo criterio que Reparto y Panel.'}</p>
 {totals.pending>0&&<p role="alert" className="bg-amber-50 text-amber-900 rounded-xl p-4">{source==='drive'?`Resultado parcial: ${totals.pending} documentos pendientes de lectura. No se consideran importes cero.`:`${totals.pending} gastos de evento sin desglose de IVA. El resultado usa su coste registrado y requiere revisión.`}</p>}
 {view==='trimestres'&&source==='sound'?<TrimestresSound ingresos={ingresos} gastos={gastos} gastosEvento={gastosEvento} facturas={facturas} year={year} cap={cap} equipo={equipo}/>:view==='resultados'?<div className="grid sm:grid-cols-2 gap-4">{card('Ingresos sin IVA',totals.income,'text-emerald-700')}{card('Gastos sin IVA',totals.expenses,'text-red-700')}{card('Resultado antes de impuestos',totals.result,totals.result>=0?'text-emerald-700':'text-red-700')}{card('Saldo de IVA estimado',totals.vat)}{source==='sound'&&porSublinea.length>0&&<div className="sm:col-span-2"><DesgloseSublineas filas={porSublinea} marcada={sub}/></div>}</div>:<>
 <Widget title="Balance provisional"><p className="text-sm text-ink-3">Resumen documental, no un balance contable completo. Faltan bancos, caja, patrimonio, préstamos y saldos iniciales; no se suponen cero.</p></Widget>
 <div className="grid sm:grid-cols-2 gap-4">{card('Facturado / ingresos con IVA',totals.incomeTotal)}{card('Gastos con IVA',totals.expenseTotal)}{card('IVA repercutido',totals.outputVat)}{card('IVA soportado documentado',totals.inputVat)}{source==='sound'?<>{card('Pendiente de cobrar',sound.receivable)}{card('Pendiente de pagar',sound.payable)}</>:<Widget className="sm:col-span-2" title="Cobros y pagos"><p>Las facturas de Drive no acreditan por sí solas el cobro o pago. Saldos de clientes y proveedores sin determinar.</p></Widget>}</div>
 </>}
 </>}
 </div>;
}
