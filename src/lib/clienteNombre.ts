// Aparte de crmSound para que el servidor (api/mcp, api/crm) no arrastre la
// conexión de la pantalla (./supabase): allí import.meta.env no existe.
import type { Cliente } from '../types';

export const normalizarCliente=(nombre:string)=>nombre.trim().toLocaleLowerCase('es');
export function clienteCoincide(nombre:string,cliente:Cliente,clientes:Cliente[]){const key=normalizarCliente(nombre);return key!==''&&key===normalizarCliente(cliente.nombre)&&clientes.filter(c=>normalizarCliente(c.nombre)===key).length===1;}
