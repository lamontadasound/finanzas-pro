// Avisos push del CRM en este dispositivo.
import { supabase } from './supabase';

const bytes = (b64: string) => { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=')); const u = new Uint8Array(new ArrayBuffer(s.length)); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
export const pushDisponible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export async function pushActivo(): Promise<boolean> {
  if (!pushDisponible() || Notification.permission !== 'granted') return false;
  const r = await navigator.serviceWorker.getRegistration('/sw.js');
  return !!(await r?.pushManager.getSubscription());
}
/** Pide permiso, guarda este dispositivo y manda un aviso de prueba. */
export async function activarPush(): Promise<string> {
  if (!pushDisponible()) throw new Error('Este navegador no admite avisos. En iPhone: Compartir → Añadir a pantalla de inicio, y actívalos desde ese icono.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('No has dado permiso para los avisos. Actívalo en los ajustes del navegador.');
  const k = await fetch('/api/crm?ruta=clave').then((r) => (r.ok ? r.json() : Promise.reject(new Error('No se pudo conectar con el servidor de avisos.')))) as { clave: string };
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(k.clave) }));
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Inicia sesión de nuevo.');
  const { error } = await supabase.from('crm_push').upsert({ endpoint: sub.endpoint, user_id: data.session.user.id, datos: sub.toJSON() });
  if (error) throw new Error('No se pudo guardar este dispositivo.');
  const p = await fetch('/api/crm?ruta=prueba', { method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}` } }).then((r) => r.json()).catch(() => null) as { push?: number; correo?: boolean } | null;
  return p?.push ? `Avisos activados: te acaba de llegar uno de prueba${p.correo ? ', y otro por correo' : ''}.` : 'Dispositivo guardado, pero el aviso de prueba no ha salido.';
}
