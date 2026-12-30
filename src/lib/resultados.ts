import {aPagarGasto,aPagarGastoEvento} from './pagoGasto';
import type {Ingreso,Gasto,GastoEvento,Factura,MovimientoSocio,Equipo} from '../types';
import {sinCapital,ivaFacturasDeCapital} from './aportaciones';
export type OpcionesCapital={movimientos?:MovimientoSocio[];facturas?:Factura[]};
import {lineaDeIngreso,lineaDeGasto,lineaDeFactura,pendienteDe} from './contabilidad';
import {gastoEventoSinIVA,gastoEventoConIVA} from './ingresoRentabilidad';
export function soundResults(ingresos:Ingreso[],gastos:Gasto[],eventos:GastoEvento[],year:string,cap:OpcionesCapital={}){
 // Las aportaciones de capital de los socios no son ingresos del negocio.
 const all=sinCapital(ingresos.filter(i=>lineaDeIngreso(i)==='montada_sound'),cap.movimientos??[]);const ids=new Set(all.map(i=>i.id));
 const inYear=(d:string)=>year==='todos'||d?.slice(0,4)===year;
 const income=all.filter(i=>i.estadoPago!=='cancelado'&&i.estadoPago!=='presupuesto'&&inYear(i.fechaEvento));
 const general=gastos.filter(g=>lineaDeGasto(g)==='montada_sound'&&inYear(g.fecha));
 // Criterio único (igual que Reparto y Panel): cada gasto de evento cuenta en la fecha de su evento.
 const delPeriodo=new Set(income.map(i=>i.id));const event=eventos.filter(g=>ids.has(g.ingresoId)&&delPeriodo.has(g.ingresoId));
 const sum=<T,>(rows:T[],fn:(r:T)=>number)=>rows.reduce((n,r)=>n+Math.round(fn(r)*100),0)/100;
 const revenue=sum(income,i=>i.baseImponible),outputVat=Math.round((sum(income,i=>i.importeIVA)+ivaFacturasDeCapital(cap.facturas??[],cap.movimientos??[],inYear,ids))*100)/100;
 const expenses=sum(general,g=>g.baseImponible)+sum(event,gastoEventoSinIVA),inputVat=sum(general,g=>g.importeIVA)+sum(event,g=>g.importeIVA??Math.max(0,gastoEventoConIVA(g)-gastoEventoSinIVA(g)));
 return {income:revenue,outputVat,expenses,inputVat,result:Math.round((revenue-expenses)*100)/100,vat:Math.round((outputVat-inputVat)*100)/100,
 incomeTotal:sum(income,i=>i.total),expenseTotal:sum(general,g=>g.total)+sum(event,gastoEventoConIVA),
 receivable:sum(income,pendienteDe),payable:sum(general.filter(g=>g.estadoPago!=='pagado'),aPagarGasto)+sum(event.filter(g=>g.estadoPago!=='pagado'),aPagarGastoEvento),
 pending:event.filter(g=>g.baseImponible==null&&g.importeIVA==null).length};
}

import {resultadosPorSublinea,sublineaDeIngreso,type FiltroSublinea} from './sublineas';
/** Ingresos, gastos y beneficio de cada sublínea, con los mismos criterios que soundResults. */
export function soundResultsPorSublinea(ingresos:Ingreso[],gastos:Gasto[],eventos:GastoEvento[],year:string,cap:OpcionesCapital={}){
 const all=sinCapital(ingresos.filter(i=>lineaDeIngreso(i)==='montada_sound'),cap.movimientos??[]);const ids=new Set(all.map(i=>i.id));
 const inYear=(d:string)=>year==='todos'||d?.slice(0,4)===year;
 const income=all.filter(i=>i.estadoPago!=='cancelado'&&i.estadoPago!=='presupuesto'&&inYear(i.fechaEvento));
 const general=gastos.filter(g=>lineaDeGasto(g)==='montada_sound'&&inYear(g.fecha));
 const delPeriodo=new Set(income.map(i=>i.id));const event=eventos.filter(g=>ids.has(g.ingresoId)&&delPeriodo.has(g.ingresoId));
 return resultadosPorSublinea(income,general,event);
}
/** Resultados de una sola sublínea: sus eventos y su parte de los gastos generales. */
export function soundResultsDeSublinea(ingresos:Ingreso[],gastos:Gasto[],eventos:GastoEvento[],year:string,sub:FiltroSublinea,cap:OpcionesCapital={}){
 if(sub==='todas')return soundResults(ingresos,gastos,eventos,year,cap);
 const por=soundResultsPorSublinea(ingresos,gastos,eventos,year,cap);
 const totalGen=gastos.filter(g=>lineaDeGasto(g)==='montada_sound'&&(year==='todos'||g.fecha?.slice(0,4)===year)).reduce((n,g)=>n+(g.baseImponible||0),0);
 const ratio=totalGen>0?por.find(s=>s.id===sub)!.generales/totalGen:0;
 const parte=gastos.map(g=>({...g,baseImponible:g.baseImponible*ratio,importeIVA:g.importeIVA*ratio,total:g.total*ratio}));
 return soundResults(sinCapital(ingresos,cap.movimientos??[]).filter(i=>sublineaDeIngreso(i)===sub),parte,eventos,year,{movimientos:cap.movimientos});
}

import {trimestre} from './repartoTrimestre';
/** Facturas emitidas de La Montada que cuentan para el IVA (ni borradores ni anuladas). */
const facturaFiscal=(f:Factura)=>f.tipo==='emitida'&&f.estado!=='borrador'&&f.estado!=='anulada'&&lineaDeFactura(f)==='montada_sound';
/** Gasto de evento sin desglose de IVA (sin base ni IVA registrados). */
export const gastoSinDesglose=(g:GastoEvento)=>g.baseImponible==null&&g.importeIVA==null&&!g.sinIva;
/**
 * Resultados por trimestre de un año y modelo 303 aproximado:
 * IVA repercutido = IVA de las facturas emitidas en el trimestre (fecha de emisión);
 * IVA soportado = IVA de los gastos del trimestre (los «Sin IVA» y sin desglose no suman).
 */
/** IVA de las compras de Inversiones que cuenta en el 303 (las marcadas, por su fecha de compra). */
export const ivaInversion=(e:Equipo)=>Math.round((e.importeIVA||0)*(e.cantidad??1)*100)/100;
export function soundTrimestres(ingresos:Ingreso[],gastos:Gasto[],eventos:GastoEvento[],facturas:Factura[],year:number,cap:OpcionesCapital={},equipo:Equipo[]=[]){
 const all=sinCapital(ingresos.filter(i=>lineaDeIngreso(i)==='montada_sound'&&i.estadoPago!=='cancelado'&&i.estadoPago!=='presupuesto'),cap.movimientos??[]);const ids=new Set(all.map(i=>i.id));
 const general=gastos.filter(g=>lineaDeGasto(g)==='montada_sound');const event=eventos.filter(g=>ids.has(g.ingresoId));
 const r2=(n:number)=>Math.round(n*100)/100||0;
 return ([1,2,3,4] as const).map(q=>{
  const t=trimestre(year,q);const en=(d?:string)=>!!d&&d.slice(0,10)>=t.inicio&&d.slice(0,10)<=t.fin;
  // Beneficio: gastos de evento en la fecha de su evento (mismo criterio que Reparto y Panel).
  // IVA soportado: por la fecha del gasto, que es la que cuenta para el 303.
  const inc=all.filter(i=>en(i.fechaEvento)),incIds=new Set(inc.map(i=>i.id)),gen=general.filter(g=>en(g.fecha)),ev=event.filter(g=>incIds.has(g.ingresoId)),evFecha=event.filter(g=>en(g.fecha));
  const ingresosSinIva=r2(inc.reduce((n,i)=>n+i.baseImponible,0));
  const gastosSinIva=r2(gen.reduce((n,g)=>n+g.baseImponible,0)+ev.reduce((n,g)=>n+gastoEventoSinIVA(g),0));
  const facs=facturas.filter(f=>facturaFiscal(f)&&en(f.fecha));
  const repercutido=r2(facs.reduce((n,f)=>n+(f.importeIVA||0),0));
  const inv=equipo.filter(e=>e.iva303&&e.area==='montada'&&en(e.fechaCompra));
  const soportado=r2(inv.reduce((n,e)=>n+ivaInversion(e),0)+gen.filter(g=>g.deducible!==false).reduce((n,g)=>n+(g.importeIVA||0),0)+evFecha.filter(g=>!g.sinIva).reduce((n,g)=>n+(g.importeIVA??0),0));
  return {q,etiqueta:t.etiqueta,inicio:t.inicio,fin:t.fin,ingresosSinIva,gastosSinIva,resultado:r2(ingresosSinIva-gastosSinIva),facturas:facs.length,repercutido,soportado,aPagar:r2(repercutido-soportado),ivaInversiones:r2(inv.reduce((n,e)=>n+ivaInversion(e),0)),sinDesglose:ev.filter(gastoSinDesglose)};
 });
}
