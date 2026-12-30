import {eventExpenseVat} from '../../lib/eventExpensePayment';
import type {GastoEvento} from '../../types';
import {ProveedorRetencionFields} from './PagoGastoFields';
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR',useGrouping:'always'} as Intl.NumberFormatOptions);

/** Base + IVA + total. El IVA hay que elegirlo (0/4/10/21 % o «Sin IVA» si se paga sin factura):
 *  sin elegir, el gasto queda incompleto para cerrar el evento. */
export function EventExpenseVatFields({value,onChange,conRetencion}:{conRetencion?:boolean;value:Partial<GastoEvento>;onChange:(p:Partial<GastoEvento>)=>void}){
 const base=value.baseImponible??((value.importe??0)-(value.importeIVA??0));
 const elegido=value.sinIva?'sin':value.porcentajeIVA==null?'':String(value.porcentajeIVA);
 const rate=value.sinIva?0:value.porcentajeIVA;
 const conBase=(b:number)=>rate==null?{baseImponible:b,importe:b,totalConIva:b}:{...eventExpenseVat(b,rate),sinIva:!!value.sinIva};
 return <>
  {conRetencion&&<ProveedorRetencionFields value={value} base={base} total={value.totalConIva??value.importe??0} onChange={onChange}/>}
  <div className="col-span-2 field-wide grid sm:grid-cols-3 gap-3">
  <label className="field"><span className="field-label">Total sin IVA</span><input aria-label="Total sin IVA del gasto" className="input-form num" type="number" inputMode="decimal" min="0" step="0.01" value={base||''} onChange={e=>onChange(conBase(Number(e.target.value)))}/></label>
  <label className="field" id="campo-iva-gasto"><span className="field-label">IVA</span><select aria-label="IVA del gasto" className="input-form" value={elegido} onChange={e=>{const v=e.target.value;if(v==='')return;onChange(v==='sin'?{...eventExpenseVat(base,0),sinIva:true}:{...eventExpenseVat(base,Number(v)),sinIva:false});}}>
   {elegido===''&&<option value="">Elige…</option>}
   {[0,4,10,21].map(n=><option key={n} value={n}>{n}%</option>)}
   <option value="sin">Sin IVA (sin factura)</option>
  </select></label>
  <div className="field"><span className="field-label">Total con IVA</span><div className="readout">{money(value.totalConIva??value.importe??0)}</div></div>
  </div>
 </>;
}
